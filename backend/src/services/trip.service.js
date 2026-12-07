const transitions = {
  scheduled: new Set(['boarding', 'in_progress', 'cancelled']),
  boarding: new Set(['in_progress', 'delayed', 'cancelled']),
  in_progress: new Set(['delayed', 'completed', 'cancelled']),
  delayed: new Set(['in_progress', 'delayed', 'completed', 'cancelled']),
  completed: new Set(),
  cancelled: new Set(),
};

export function transitionTripStatus(currentStatus, nextStatus) {
  if (!transitions[currentStatus]?.has(nextStatus)) {
    throw Object.assign(new Error(`Trip cannot transition from ${currentStatus} to ${nextStatus}.`), { statusCode: 409 });
  }
  return nextStatus;
}
