// Advance one session in 15-minute steps. The regular performance suite
// separately exercises real timer intervals without advancing the clock.
process.env.DESK_SESSION='1';
await import('./desk-performance-qa.mjs');
