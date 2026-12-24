import { json } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { PUBLIC_TURNSTILE_SITE_KEY } from "$app/env/public";
import { submitToIngest, screenSubmission } from "@reddoorla/maintenance/forms";
import {
  upsertCrmContact,
  addCrmTags,
  addCrmNote,
  attributionFields,
  phoneWasDropped,
} from "$lib/ghl/client";
import { normalizeZone } from "$lib/schedule/timezone";
import { bookAppointment, TAG_SCHEDULED_A_CALL } from "$lib/ghl/booking";
import { fetchAppointment } from "$lib/ghl/appointment";
import { leadSource } from "$lib/server/lead-source";
import { alertLead } from "$lib/server/lead-alert";
import { auditBookingNote } from "$lib/report/schedule-link";
import type { RequestHandler } from "./$types";

export const prerender = false;

const MAX_LEN = { email: 254, name: 200, phone: 40, sourceUrl: 2000, campaign: 100, startTime: 40 };
// Cloudflare documents a token as at most 2048 characters.
const MAX_TOKEN = 2048;

/**
 * Booking differs from /api/inquiry in one important way: there, ingest is the
 * source of record and the CRM is a sync on top, so the CRM is called last and
 * never fails the request. Here the CRM call IS the outcome — if the
 * appointment does not exist in their calendar, nothing was booked, and
 * telling the visitor otherwise would be a lie they only discover when nobody
 * joins the call. So the appointment is made FIRST and a failure is surfaced;
 * ingest is notified afterwards so a booking is never invisible to the team.
 */
export const POST: RequestHandler = async ({ request, fetch, url, getClientAddress }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Malformed request." }, { status: 400 });
  }

  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const email = str(body.email);
  const name = str(body.name);
  const phone = str(body.phone);
  const startTime = str(body.startTime);
  // Cut, never refused: an ad's URL can be longer, and the visitor cannot fix it.
  const sentFrom = str(body.sourceUrl);
  const sourceUrl = sentFrom.slice(0, MAX_LEN.sourceUrl);
  const campaign = str(body.campaign);
  // Dropped rather than rejected when unrecognised: the booking is what matters
  // here, and an absent zone only costs the visitor the Mountain-time rendering
  // they were already getting.
  const timezone = normalizeZone(body.timezone);

  // Bot screen ahead of every validation error, as on /api/inquiry: a filled
  // honeypot is silently accepted so a bot learns nothing from the difference
  // between an accepted and a rejected payload.
  const ts = Number(body.ts);
  const screen = screenSubmission({
    botField: str(body.botField) || null,
    elapsedMs: Number.isFinite(ts) && ts > 0 ? Date.now() - ts : null,
  });
  if (!screen.ok) return json({ success: true });

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Please provide a valid email address." }, { status: 400 });
  }
  if (!name) {
    return json({ error: "Please tell us your name." }, { status: 400 });
  }
  // A time we cannot parse is a bug or a bot — no visitor can produce one by
  // filling the form, so there is nothing for them to correct.
  if (!startTime || Number.isNaN(Date.parse(startTime))) {
    return json({ error: "Please choose a time." }, { status: 400 });
  }
  if (
    email.length > MAX_LEN.email ||
    name.length > MAX_LEN.name ||
    phone.length > MAX_LEN.phone ||
    campaign.length > MAX_LEN.campaign ||
    startTime.length > MAX_LEN.startTime
  ) {
    return json({ error: "One of the fields is too long — please shorten it." }, { status: 400 });
  }

  const alert = (problem: string, time: string) =>
    body.testMode === true
      ? Promise.resolve(false)
      : alertLead(
          { form: "booking", problem, email, name, phone, message: `Intro call for ${time}.` },
          fetch,
        );
  const NOT_BOOKED =
    "This call is NOT booked, and this booking is not in the submissions store. The visitor was told it failed.";

  if (!env.CRM_FUNNEL_ACTIVE_TOKEN) {
    console.error("[book] CRM_FUNNEL_ACTIVE_TOKEN not set");
    await alert(NOT_BOOKED, startTime);
    return json(
      { error: "Booking is temporarily unavailable. Please email info@reddoorla.com." },
      { status: 500 },
    );
  }

  // The contact must exist before an appointment can reference it. Upsert
  // rather than assume: this page is reachable cold, so the person booking may
  // never have filled in the application.
  const contact = await upsertCrmContact({
    token: env.CRM_FUNNEL_ACTIVE_TOKEN,
    fetch,
    email,
    name,
    phone,
    timezone,
    customFields: attributionFields(campaign),
  });
  if (!contact.ok) {
    console.error(`[book] contact upsert failed (${contact.status}): ${contact.error}`);
    await alert(NOT_BOOKED, startTime);
    return json(
      { error: "Something went wrong. Please try again or email info@reddoorla.com." },
      { status: 502 },
    );
  }

  // Same conflict as on the application path (see phoneWasDropped): a number
  // already sitting on another contact is dropped on an otherwise clean 200.
  //
  // A console line was the whole response here, which left the CRM record for a
  // BOOKED CALL with no number and no trace that one was given. Measured on a
  // real staging booking 2026-08-19: the visitor typed a phone, the contact
  // saved without one, and the CRM's own reminder note read "Phone:  | Email:
  // …" — so the person Tim would ring before the call had nothing to ring.
  //
  // The application path already writes the number into a note for exactly this
  // (see the "Cell as entered" block in buildContactNote), and a booking is the
  // stronger case for it: a call is scheduled. Ingest holds the number either
  // way; this is so the record a human opens does too.
  if (phoneWasDropped(phone, contact.data.storedPhone)) {
    console.warn(
      `[book] contact ${contact.data.contactId}: submitted phone NOT stored (already on another contact)`,
    );
    // Deliberately not awaited into the failure path: the booking is what the
    // visitor came for, and a note that will not write is not a reason to fail
    // it. Logged rather than surfaced.
    const note = await addCrmNote({
      token: env.CRM_FUNNEL_ACTIVE_TOKEN,
      fetch,
      contactId: contact.data.contactId,
      body:
        `Cell as entered when booking: ${phone}` +
        ` — NOT saved to this contact; that number is already on another record.`,
    });
    if (!note.ok) {
      console.error(`[book] phone-conflict note failed (${note.status}): ${note.error}`);
    }
  }

  const appointment = await bookAppointment({
    token: env.CRM_FUNNEL_ACTIVE_TOKEN,
    fetch,
    contactId: contact.data.contactId,
    startTime,
    title: `Intro call — ${name}`,
  });
  if (!appointment.ok) {
    console.error(`[book] appointment failed (${appointment.status}): ${appointment.error}`);
    // Slot validation is left ON in bookAppointment, so the CRM rejects a time
    // that was taken between page load and submit: a 400, measured live
    // (docs/inquiry-funnel.md). The visitor CAN fix that, by choosing again — so
    // say so, and tell the page to refresh its slots. Any other 4xx (a refused
    // token, a missing calendar, a rate limit) would refuse every slot alike.
    const taken = [400, 409, 422].includes(appointment.status);
    if (!taken) {
      await alert(
        "The CRM did not confirm this call: check the calendar. The visitor was told to try again or email. The contact is in the CRM, but this booking is not in the submissions store.",
        startTime,
      );
    }
    return json(
      {
        error: taken
          ? "That time was just taken. Please choose another."
          : "We couldn’t confirm that booking. Please try again or email info@reddoorla.com.",
        refreshSlots: taken,
      },
      { status: taken ? 409 : 502 },
    );
  }

  // Best-effort from here — the appointment is real and confirmed, so nothing
  // below may turn a successful booking into a failure the visitor sees.
  const tagged = await addCrmTags({
    token: env.CRM_FUNNEL_ACTIVE_TOKEN,
    fetch,
    contactId: contact.data.contactId,
    tags: [TAG_SCHEDULED_A_CALL],
  });
  if (!tagged.ok) console.warn(`[book] tag failed: ${tagged.error}`);

  // A call booked from an audit report's buttons names the report on the
  // record (LG-06, B-18). Written only once the appointment exists: before it,
  // a slot taken since page load (the 409 above) left a note for a call that
  // was never booked, and each retry added another.
  const auditNote = auditBookingNote(sourceUrl);
  if (auditNote) {
    const note = await addCrmNote({
      token: env.CRM_FUNNEL_ACTIVE_TOKEN,
      fetch,
      contactId: contact.data.contactId,
      body: auditNote,
    });
    if (!note.ok) {
      console.error(`[book] audit-reference note failed (${note.status}): ${note.error}`);
    }
  }

  let alerted: Promise<boolean> | undefined;
  if (env.FORMS_INGEST_URL && env.FORMS_INGEST_TOKEN && body.testMode !== true) {
    const userAgent = request.headers.get("user-agent")?.trim();
    let clientIp: string | undefined;
    try {
      clientIp = getClientAddress();
    } catch {
      /* some adapters expose no client address */
    }
    // Forwarded as /api/inquiry forwards it: without one, central ingest files
    // the row as spam and emails nobody.
    const rawToken = str(body.turnstileToken);
    const turnstileToken = rawToken.length <= MAX_TOKEN ? rawToken : "";
    const meta = {
      ...(turnstileToken ? { turnstileToken } : {}),
      ...(clientIp ? { clientIp } : {}),
      ...(userAgent ? { userAgent } : {}),
    };
    const from = leadSource(body.source, sentFrom);
    const result = await submitToIngest({
      url: env.FORMS_INGEST_URL,
      token: env.FORMS_INGEST_TOKEN,
      fetch,
      // The call is already booked and the visitor is waiting to be told: the
      // package's 20s is too long to hold that back.
      timeoutMs: 8_000,
      payload: {
        // Central ingest refuses a form type it does not know, and it knows no
        // "booking": sent as one, every booking was dropped (B02-02). A booked
        // call is a lead, so it rides as "inquiry", as the friction survey does;
        // `kind` and the message's first words say what it is.
        formType: "inquiry",
        name,
        ...(phone ? { phone } : {}),
        // No top-level `email`: ingest answers one with "Thanks for your
        // inquiry", and the CRM has already sent this visitor a confirmation of
        // the call. The address is in `booker` below instead.
        message: `Intro call booked for ${appointment.data.startTime}.`,
        sourceUrl: sourceUrl || `${url.origin}${url.pathname}`,
        utm: from.utm,
        extra: {
          ...from.extra,
          kind: "booking",
          // Nested, as `crm` is: ingest's spam score reads the message and every
          // top-level string as something the visitor typed. There, an address like
          // info@brndstrtgy-group.com scores 55 of the 50 that buckets.
          booker: { email },
          startTime: appointment.data.startTime,
          // Carried so the team notification says which zone the visitor read
          // the time in. `startTime` is absolute and unambiguous; the human
          // reading it is not.
          ...(timezone ? { timezone } : {}),
          // The join keys back to the CRM. Free to record here because booking
          // is CRM-FIRST: the contact must exist before an appointment can
          // reference it.
          crm: {
            appointmentId: appointment.data.appointmentId,
            contactId: contact.data.contactId,
          },
          // The message is this endpoint's template, the same for everyone at
          // the same time; what the visitor typed is the name.
          composedMessage: true,
          visitorText: name,
        },
        ...(Object.keys(meta).length ? { _meta: meta } : {}),
      },
    });
    if (!result.ok) console.error(`[book] ingest failed (${result.status}): ${result.error}`);
    // The call is booked either way, so the visitor's answer does not change.
    // Not awaited here, so it runs alongside the read below.
    if (!result.ok) {
      alerted = alert(
        "This call is booked in the CRM, but the submissions store did not confirm the booking.",
        appointment.data.startTime,
      );
    } else if (!turnstileToken && PUBLIC_TURNSTILE_SITE_KEY?.trim()) {
      alerted = alert(
        "This call is booked in the CRM. The page could not get a Turnstile token, so the store filed the booking as spam.",
        appointment.data.startTime,
      );
    }
  }

  // The create response carries no end (measured on a live booking,
  // 2026-10-22), but the appointment record does, and it is what the page
  // reads the call's length from. One read, best-effort: without it the page
  // shows no length, never a wrong one.
  let endTime = appointment.data.endTime;
  if (!endTime && appointment.data.appointmentId) {
    const read = await fetchAppointment({
      token: env.CRM_FUNNEL_ACTIVE_TOKEN,
      fetch,
      eventId: appointment.data.appointmentId,
    });
    if (read.ok) endTime = read.data.endTime;
    else console.warn(`[book] end read failed (${read.status}): ${read.error}`);
  }

  await alerted;

  // The id is the same bearer id the CRM's confirmation email links by, so the
  // page can offer the same calendar, reschedule and cancel routes it does.
  return json({
    success: true,
    startTime: appointment.data.startTime,
    ...(endTime ? { endTime } : {}),
    ...(appointment.data.appointmentId ? { eventId: appointment.data.appointmentId } : {}),
  });
};
