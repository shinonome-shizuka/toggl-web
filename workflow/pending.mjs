// Shared by the report, status item and shortcut; history stays persisted.
export function needsRecognition(record) {
 return !record.handoff?.finished && (record.interruption?.status === 'pending' || !!record.handoff);
}
export function needsAttention(record) { return !record.resumedAt || needsRecognition(record); }
