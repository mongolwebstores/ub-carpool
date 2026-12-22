export type Dir = 'to' | 'from';
export type Car = { model: string; color: string; plate: string };
export type Person = { id: string; name: string; woman?: boolean; car?: Car; phone?: string; sample?: boolean };
export type Ride = {
  id: string;
  driverId: string;
  dir: Dir;
  time: string; // departure, "HH:MM"
  seats: number; // seats offered in total
  start: string; // stop id: where the drive to work starts, or where the drive home ends
  pickups: string[]; // stop ids along the way, start included
  womenOnly: boolean;
  days: number[] | null; // repeat on weekdays, 0 = Sunday
  date: string | null; // one single day, "YYYY-MM-DD"
  cancelled: string[]; // days the driver cancelled
};
export type Status = 'requested' | 'accepted' | 'declined' | 'cancelled' | 'done';
export type After = { happened?: boolean; thumbs?: 'up' | 'down'; alt?: Alt };
export type Alt = 'car' | 'bus' | 'taxi' | 'walk';
export type Booking = {
  id: string;
  rideId: string;
  date: string;
  riderId: string;
  stopId: string;
  status: Status;
  by?: 'driver' | 'rider'; // who cancelled
  msgs: { from: string; key: 'here' | 'late' }[];
  after?: After;
};
export type OpenRequest = { id: string; riderId: string; dir: Dir; time: string; stopId: string; date: string | null };
export type Notice = { id: string; key: string; name?: string; seen: boolean };
export type Report = { about: string; reason: string; text: string; date: string };
export type SurveyAnswer = { district: string; start: string; car: boolean; drive: boolean; ride: boolean; why?: string };
export type State = {
  v: number;
  me: Person | null;
  people: Person[];
  rides: Ride[];
  bookings: Booking[];
  open: OpenRequest[];
  blocked: string[];
  reports: Report[];
  notices: Notice[];
  survey: SurveyAnswer[];
  demo: { empty: boolean; full: boolean; mapFail: boolean };
};
