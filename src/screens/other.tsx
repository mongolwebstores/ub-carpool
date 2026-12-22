// Landing, join, company view, survey, privacy and the shared-ride page.
import { useEffect, useState } from 'react';
import { company } from '../company';
import { sampleTrips, districts, type Trip } from '../data/sample';
import { companyTotals, csv, surveyTotals, type Total } from '../data/stats';
import * as store from '../data/store';
import { person } from '../data/rules';
import { stopById, stops } from '../lib/geo';
import { Segments, fill, go, stopName, useT, useUi } from '../ui/parts';

const Facts = () => {
  const t = useT();
  return (
    <dl className="facts">
      {([[t.factName, company.name], [t.factSite, company.siteAddress], [t.factPeople, company.employees], [t.factShift, company.shiftTimes], [t.factReward, company.reward]] as const).map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
};

export function Landing() {
  const t = useT();
  return (
    <>
      <h1>{t.heroTitle}</h1>
      <p className="lead">{t.heroText}</p>
      <div className="row cta">
        <button className="btn primary big" onClick={() => go('/find')}>{t.needRide}</button>
        <button className="btn big" onClick={() => go('/offer')}>{t.driving}</button>
      </div>
      <p className="legend">{t.legend}</p>
      <section>
        <h2>{t.howTitle}</h2>
        <ol className="road"><li>{t.how1}</li><li>{t.how2}</li><li>{t.how3}</li></ol>
      </section>
      <section>
        <h2>{t.forCompany}</h2>
        <p>{t.forCompanyText}</p>
        <h3>{t.forCompanyFacts}</h3>
        <Facts />
        <div className="row"><button className="btn" onClick={() => go('/company')}>{t.seeCompany}</button><button className="btn quiet" onClick={() => go('/survey')}>{t.takeSurvey}</button></div>
      </section>
      <footer><a href="#/privacy">{t.privacy}</a></footer>
    </>
  );
}

export function Join() {
  const t = useT();
  const [step, setStep] = useState(0);
  const [code, setCode] = useState('');
  const [contact, setContact] = useState('');
  const [verify, setVerify] = useState('');
  const [name, setName] = useState('');
  const [car, setCar] = useState<'y' | 'n' | null>(null);
  const [adult, setAdult] = useState(false);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false); // live: the email with the code is on its way
  const [busy, setBusy] = useState(false);
  const next = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (busy) return;
    setBusy(true);
    try {
      await advance();
    } catch (x) {
      const k = (x as { message?: string }).message;
      setError(k === 'domain' ? t.joinDomainBad : k === 'code' ? t.joinCodeBad : t.netBad);
    } finally {
      setBusy(false);
    }
  };
  const advance = async () => {
    if (step === 0) return (await store.checkCode(code)) ? setStep(1) : setError(t.joinCodeBad);
    if (step === 1 && store.live && !sent) {
      const bad = /^\S+@\S+\.\S+$/.test(contact.trim()) ? await store.sendCode(contact) : 'joinEmailBad';
      return bad ? setError(t.joinEmailBad) : setSent(true);
    }
    if (step === 1) {
      if (!(await store.verifyCode(contact, verify))) return setError(t.joinVerifyBad);
      setContact('');
      if (store.live && store.getState().me) return arrive(); // joined before, on this or another phone
      return setStep(2);
    }
    if (!name.trim()) return setError(t.joinNameBad);
    if (!adult) return setError(t.joinAdultBad);
    await store.join(name, code, phone);
    store.say('hello', name.trim());
    arrive();
  };
  const arrive = () => {
    const to = sessionStorage.getItem('after-join');
    sessionStorage.removeItem('after-join');
    go(to ?? (car === 'y' ? '/offer' : '/find'));
  };
  return (
    <form className="form" onSubmit={next} noValidate>
      <h1 className="small">{t.joinTitle}</h1>
      <p className="steps" aria-label={`${step + 1} / 3`}>{[0, 1, 2].map((i) => <i key={i} className={i <= step ? 'lit' : ''} />)}</p>
      {step === 0 && <label className="field">{t.joinCode}<input key="c" autoFocus value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" /><small className="hint">{t.joinCodeHint}</small></label>}
      {step === 1 && (
        <>
          <label className="field">{t.joinContact}<input key="m" autoFocus value={contact} onChange={(e) => setContact(e.target.value)} disabled={sent} {...(store.live ? { type: 'email', autoComplete: 'email' } : { autoComplete: 'off' })} /><small className="hint">{t.joinContactHint}</small></label>
          {(!store.live || sent) && <label className="field">{t.joinVerify}<input value={verify} onChange={(e) => setVerify(e.target.value)} inputMode="numeric" maxLength={store.live ? 6 : 4} autoComplete={store.live ? 'one-time-code' : 'off'} /><small className="hint">{t.joinVerifyHint}</small></label>}
          {store.live && sent && <button type="button" className="btn quiet" onClick={() => (setSent(false), setVerify(''), setError(''))}>{t.joinEmailOther}</button>}
        </>
      )}
      {step === 2 && (
        <>
          <label className="field">{t.joinName}<input key="n" autoFocus value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /><small className="hint">{t.joinNameHint}</small></label>
          {store.live && <label className="field">{t.joinPhone}<input type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" /><small className="hint">{t.joinPhoneHint}</small></label>}
          <Segments label={t.joinCar} value={car} options={[['y', t.joinCarYes], ['n', t.joinCarNo]]} onChange={setCar} />
          <label className="switch"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /><span>{t.joinAdult}</span></label>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary big" aria-busy={busy}>{step === 0 ? (store.live ? t.joinConfirm : t.joinSend) : step === 1 ? (store.live && !sent ? t.joinSend : t.joinConfirm) : t.joinDone}</button>
      <p><a href="#/privacy">{t.privacy}</a></p>
    </form>
  );
}

const Num = ({ v, label, hint }: { v: Total; label: string; hint?: string }) => {
  const t = useT();
  return <div><dt>{label}{hint && <small>{hint}</small>}</dt><dd className={v === null ? 'hid' : ''}>{v === null ? t.coHiddenCell : v}</dd></div>;
};
const Bars = ({ rows }: { rows: { label: string; v: Total; text?: string }[] }) => {
  const t = useT();
  const max = Math.max(1, ...rows.map((r) => r.v ?? 0));
  return (
    <ul className="bars">
      {rows.map((r) => <li key={r.label}><span>{r.label}</span><i style={{ width: `${((r.v ?? 0) / max) * 100}%` }} /><b>{r.v === null ? t.coHiddenCell : r.text ?? r.v}</b></li>)}
    </ul>
  );
};

type Totals = Omit<ReturnType<typeof companyTotals>, 'weeks'> & { weeks: { week: number; seats: Total }[] };
type Answers = ReturnType<typeof surveyTotals>;

export function Company() {
  return store.live ? <RealCompany /> : <SampleCompany />;
}
/** Live: the server counts, hides small groups, and answers only the company contact. */
function RealCompany() {
  const t = useT();
  const { lang } = useUi();
  const [got, setGot] = useState<{ c: Totals; v: Answers } | null>(null);
  const [no, setNo] = useState('');
  useEffect(() => {
    store.companyReport().then(
      (r) => setGot({
        c: { ...(r as Totals), routes: { shown: r.routes, hidden: r.routesHidden }, weeks: r.weeks.map((w: { seats: Total }, i: number) => ({ week: i, seats: w.seats })) },
        v: r.survey,
      }),
      (e) => setNo(e?.message === 'admin' || e?.code === '42501' ? 'coAdminOnly' : 'netBad'),
    );
  }, []);
  if (!got) return <div className="company"><h1 className="small">{t.coTitle}</h1><p role="status">{no === 'coAdminOnly' ? t.coAdminOnly : no ? t.netBad : t.loading}</p><div className="row"><button className="btn" onClick={() => go('/survey')}>{t.takeSurvey}</button></div></div>;
  return <CompanyView c={got.c} v={got.v} area={(id) => stopName(id, lang) || id} />;
}
function SampleCompany() {
  const s = store.useApp();
  const { lang } = useUi();
  const mine: Trip[] = s.bookings.filter((b) => b.riderId === 'me' && b.status === 'done' && b.after?.happened !== false).map((b) => {
    const ride = store.getState().rides.find((r) => r.id === b.rideId);
    return { week: 3, area: stopById(b.stopId)?.area.mn ?? '', rider: 'me', driver: ride ? person(s, ride.driverId)?.id ?? '' : '', ride: b.rideId + b.date, status: 'done', alt: b.after?.alt };
  });
  const c = companyTotals([...sampleTrips(), ...mine]);
  const v = surveyTotals(s.survey);
  return <CompanyView c={c} v={v} area={(a) => stops.find((x) => x.area.mn === a)?.area[lang] ?? a} />;
}
function CompanyView({ c, v, area }: { c: Totals; v: Answers; area: (id: string) => string }) {
  const t = useT();
  const save = () => {
    const rows: (string | number | null)[][] = [
      [t.coTitle, ...(store.live ? [] : [t.sample])],
      [t.coRiders, c.riders], [t.coDrivers, c.drivers], [t.coRides, c.rides], [t.coSeats, c.seats], [t.coNoSeat, c.noseat], [t.coCancel, c.cancelled], [t.coCars, c.carsHome],
      [], [t.coRoutes], ...c.routes.shown.map((r) => [area(r.area), r.trips]),
      [], [t.coSurvey], [t.coDistrict, t.coSurveyAll, t.coHasCar, t.coWillDrive, t.coWillRide], ...v.shown.map((r) => [t.district[r.district as keyof typeof t.district], r.people, r.car, r.drive, r.ride]),
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv(rows, t.coHiddenCell)], { type: 'text/csv;charset=utf-8' }));
    a.download = store.live ? 'company-totals.csv' : 'company-totals-sample.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="company">
      <div className="list-head"><h1 className="small">{t.coTitle}</h1><span className="sample">{t.sample}</span></div>
      <p>{t.coText} {t.coPrivacy}</p>
      <dl className="totals">
        <Num v={c.seats} label={t.coSeats} /><Num v={c.rides} label={t.coRides} /><Num v={c.riders} label={t.coRiders} /><Num v={c.drivers} label={t.coDrivers} />
        <Num v={c.noseat} label={t.coNoSeat} /><Num v={c.cancelled} label={t.coCancel} /><Num v={c.carsHome} label={t.coCars} hint={t.coCarsHint} />
      </dl>
      <div className="split">
        <section><h2>{t.coWeeks}</h2><Bars rows={c.weeks.map((w) => ({ label: fill(t.coWeek, { n: w.week + 1 }), v: w.seats }))} /></section>
        <section>
          <h2>{t.coRoutes}</h2>
          <Bars rows={[...c.routes.shown].sort((x, y) => y.trips - x.trips).slice(0, 6).map((r) => ({ label: area(r.area), v: r.trips, text: fill(t.coTrips, { n: r.trips }) }))} />
          {c.routes.hidden > 0 && <p className="hint">{fill(t.coHidden, { n: c.routes.hidden })}</p>}
        </section>
      </div>
      <section>
        <h2>{t.coSurvey}</h2>
        <div className="table">
          <table>
            <thead><tr><th>{t.coDistrict}</th><th>{t.coSurveyAll}</th><th>{t.coHasCar}</th><th>{t.coWillDrive}</th><th>{t.coWillRide}</th></tr></thead>
            <tbody>{v.shown.map((r) => <tr key={r.district}><th>{t.district[r.district as keyof typeof t.district]}</th>{[r.people, r.car, r.drive, r.ride].map((x, i) => <td key={i}>{x ?? t.coHiddenCell}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {v.hidden > 0 && <p className="hint">{fill(t.coHidden, { n: v.hidden })}</p>}
      </section>
      <section><h2>{t.coReward}</h2><p>{company.reward}. {t.coRewardText}</p></section>
      <div className="row"><button className="btn primary" onClick={save}>{t.coCsv}</button><button className="btn" onClick={() => go('/survey')}>{t.takeSurvey}</button></div>
    </div>
  );
}

export function Survey() {
  const t = useT();
  const [a, setA] = useState<Record<string, string>>({});
  const [bad, setBad] = useState(false);
  const [done, setDone] = useState(false);
  const [code, setCode] = useState(store.savedCode());
  const [error, setError] = useState('');
  const askCode = store.live && !store.savedCode();
  const put = (k: string) => (v: string) => (setA({ ...a, [k]: v }), setBad(false));
  if (done)
    return <div className="empty first" role="status"><h1 className="small">{t.suThanks}</h1><div className="row"><button className="btn primary" onClick={() => go('/')}>{t.navHome}</button><button className="btn" onClick={() => go('/company')}>{t.seeCompany}</button></div></div>;
  const yn = [['y', t.yes], ['n', t.no]] as [string, string][];
  const send = async () => {
    setError('');
    if (!a.district || !a.start || !a.car || !a.ride || (a.car === 'y' && !a.drive)) return setBad(true);
    try {
      await store.answerSurvey({ district: a.district, start: a.start, car: a.car === 'y', drive: a.car === 'y' && a.drive === 'y', ride: a.ride === 'y', why: a.why }, code);
      setDone(true);
    } catch (e) {
      setError((e as Error).message === 'code' ? t.joinCodeBad : t.netBad);
    }
  };
  return (
    <div className="form">
      <h1 className="small">{t.suTitle}</h1>
      <p>{t.suText}</p>
      <Segments label={t.suDistrict} value={a.district ?? null} options={districts.map((d) => [d as string, t.district[d]])} onChange={put('district')} />
      <Segments label={t.suStart} value={a.start ?? null} options={[['08:00', '08:00'], ['08:30', '08:30'], ['09:00', '09:00'], ['other', t.suOther]]} onChange={put('start')} />
      <Segments label={t.suCar} value={a.car ?? null} options={yn} onChange={put('car')} />
      {a.car === 'y' && <Segments label={t.suDrive} value={a.drive ?? null} options={yn} onChange={put('drive')} />}
      <Segments label={t.suRide} value={a.ride ?? null} options={yn} onChange={put('ride')} />
      <label className="field">{t.suWhy}<textarea rows={2} maxLength={300} value={a.why ?? ''} onChange={(e) => put('why')(e.target.value)} /></label>
      {askCode && <label className="field">{t.joinCode}<input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" /></label>}
      {(bad || error) && <p className="error" role="alert">{bad ? t.suBad : error}</p>}
      <button className="btn primary big" onClick={send}>{t.suSend}</button>
    </div>
  );
}

export function Privacy() {
  const t = useT();
  const s = store.useApp();
  const [sure, setSure] = useState(false);
  return (
    <div className="form">
      <h1 className="small">{t.prTitle}</h1>
      {t.pr.map(([h, p]) => <section key={h} className="para"><h2>{h}</h2><p>{p}</p></section>)}
      {store.live && s.me && <button className="btn" onClick={() => void store.signOut().then(() => go('/'))}>{t.signOut}</button>}
      {s.me && (sure ? (
        <div className="ask"><p>{t.prDeleteSure}</p><div className="row"><button className="btn" onClick={async () => (await store.deleteMe(), store.getState().me || (store.say('prDeleted'), go('/')))}>{t.prDelete}</button><button className="btn quiet" onClick={() => setSure(false)}>{t.keep}</button></div></div>
      ) : <button className="btn" onClick={() => setSure(true)}>{t.prDelete}</button>)}
    </div>
  );
}

export type Shared = { n: string; c?: string; k?: string; p?: string; t: string; d: string; r: string[]; x: number };
export function readShared(code: string): Shared | null {
  try {
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const v = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))) as Shared;
    return typeof v.n === 'string' && Array.isArray(v.r) && typeof v.x === 'number' && Date.now() < v.x ? v : null;
  } catch {
    return null;
  }
}
export function Share({ code }: { code: string }) {
  const t = useT();
  const { lang } = useUi();
  const v = readShared(code);
  if (!v) return <div className="empty first"><h1 className="small">{t.shExpired}</h1><p>{t.shExpiredText}</p></div>;
  return (
    <>
      <div className="list-head"><h1 className="small">{fill(t.shTitle, { name: v.n })}</h1><span className="sample">{t.sample}</span></div>
      <p>{t.shText}</p>
      <dl className="facts">
        <div><dt>{t.time}</dt><dd>{v.d}, {v.t}</dd></div>
        <div><dt>{t.shRoute}</dt><dd>{v.r.map((id) => (id === 'site' ? t.work : stopName(id, lang))).join(' → ')}</dd></div>
        <div><dt>{t.carModel}</dt><dd>{v.c}{v.k ? ', ' + (t.colors[v.k] ?? '') : ''}</dd></div>
        <div><dt>{t.plate}</dt><dd>{v.p}</dd></div>
      </dl>
      <p className="hint">{fill(t.shUntil, { time: new Date(v.x).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ulaanbaatar' }) })}</p>
    </>
  );
}
