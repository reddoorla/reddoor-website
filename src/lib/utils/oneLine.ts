// Collapses every line break to a space. Values written one per line into a
// CRM note or an ingest message must not be able to start a line of their own.
export const oneLine = (s: string) => s.replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, " ").trim();
