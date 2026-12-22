// All the numbers that decide how matching works. Change them here only.
// They are starting guesses, not researched facts.
export const settings = {
  timeWindowMin: 20, // ride must leave within this many minutes of the rider's time
  maxWalkMin: 10, // longest walk to a pickup point
  walkMetresPerMin: 75, // normal walking speed
  walkDetour: 1.3, // real walks are longer than a straight line
  roadReachM: 450, // a pickup point counts as "on the driver's road" within this distance
  maxSeats: 6,
  maxPickups: 4,
  smallestGroup: 5, // the company view hides any group smaller than this
  keepDays: 90, // ride details are deleted after this many days
  shareHoursAfter: 3, // a shared ride link stops working this long after departure
  demoAnswerMs: 3200, // demo only: how long a sample driver takes to answer
};
