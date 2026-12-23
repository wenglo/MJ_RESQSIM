/**
 * Center · "Durchsage" block in the microphones area: where the instructor's announcements go (speaker at the Pi in
 * the simulation room) and a test chime to check the setup without a microphone. The talk button itself is in the
 * instructor (push-to-talk).
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, HubState, SystemInfo } from '@resqsim/web-shared/hub';
import { speakerAnswers, SpeakerHit, speakerHitStatus, suggestTalkback, TALKBACK_EXAMPLE, talkbackState, talkbackUrlOk } from './talkbackModel';
import { searchProgress, toast } from './ui';

export function buildTalkback() {
  const fUrl = h('input', { placeholder: TALKBACK_EXAMPLE, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Adresse des Lautsprechers' }) as HTMLInputElement;
  const state = h('small');
  const msg = h('div', { class: 'msg' });
  const say = (text: string, cls = 'note') => msg.replaceChildren(text ? h('div', { class: cls }, text) : '');
  let target: string | null = null;
  let edited = false;
  let answers: boolean | undefined;
  fUrl.addEventListener('input', () => { edited = true; });

  const saveBtn = btn('Speichern', () => void save(), 'btn small primary');
  const testBtn = btn('Probe-Gong', () => void test(), 'btn small');
  const offBtn = btn('Aus', () => void save(''), 'btn small');

  async function save(value = fUrl.value.trim()) {
    if (value && !talkbackUrlOk(value)) { say(`Adresse des Lautsprechers, z. B. ${TALKBACK_EXAMPLE}`, 'err'); return; }
    try {
      const r = await api<{ target: string | null }>('/api/talkback', 'PUT', { target: value });
      edited = false;
      if (!r.target) fUrl.value = '';
      say(r.target ? 'Gespeichert. Mit „Probe-Gong“ prüfen, ob es im Simulationsraum zu hören ist.' : 'Durchsagen aus.', 'ok');
    } catch (e) { say((e as Error).message, 'err'); }
  }

  async function test() {
    testBtn.disabled = true;
    say('Sende Gong an den Lautsprecher …');
    try {
      const r = await api<{ message: string }>('/api/talkback/test', 'POST');
      say(r.message, 'ok');
      toast('Probe-Gong gesendet');
    } catch (e) { say((e as Error).message, 'err'); }
    finally { testBtn.disabled = !target; }
  }

  // find the speaker: the hub asks every Pi on the local network for the path "vog" (silent)
  const found = h('div', { class: 'found' });
  const findBtn = btn('Im Netz suchen', () => void discover(), 'btn small');
  async function discover() {
    findBtn.disabled = true;
    say('');
    const prog = searchProgress('Suche Lautsprecher im Netz …', 'meist ~13 s', 13000);
    found.replaceChildren(prog.el);
    try {
      const res = await api<SpeakerHit[]>('/api/speakers/discover');
      found.replaceChildren(...(res.length ? res.map(hit) : [h('div', { class: 'note' },
        'Kein Lautsprecher gefunden. Pi an und am selben Router, Skript mit Lautsprecher ausgeführt? Netze mit mehr als '
        + '254 Adressen werden nicht abgesucht – dort die Adresse eintragen.')]));
    } catch (e) { found.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
    finally { prog.stop(); findBtn.disabled = false; }
  }
  function hit(d: SpeakerHit) {
    const b = btn('', () => { fUrl.value = d.url; found.replaceChildren(); void save(d.url); }, 'hit');
    b.replaceChildren(h('b', {}, d.host), h('span', {}, speakerHitStatus(d)));
    return b;
  }

  const el = h('div', { class: 'talk' },
    h('h3', { class: 'sub' }, 'Durchsage (Voice of God)'),
    h('p', { class: 'note' }, 'Der Instruktor spricht über die Sprechtaste im Instruktor, ein Lautsprecher am Raspberry Pi im '
      + 'Simulationsraum spielt es ab (Einrichtung: scripts/pi/README.md, Abschnitt 4). Funktioniert, wenn der Instruktor auf '
      + 'diesem Laptop läuft oder über den öffentlichen Zugang – im lokalen Netz geben Browser das Mikrofon nur über https frei.'),
    h('div', { class: 'line' }, h('i', { class: 'dot wait' }), state),
    h('div', { class: 'pairWide' }, h('label', { class: 'field' }, h('span', {}, 'Lautsprecher (Adresse)'), fUrl), saveBtn),
    found,
    h('div', { class: 'acts' }, findBtn, testBtn, offBtn),
    msg);

  function render() {
    const s = talkbackState(target, answers);
    (el.querySelector('.dot') as HTMLElement).className = `dot ${s.dot}`;
    if (state.textContent !== s.text) state.textContent = s.text;
  }

  return {
    el,
    update(st: HubState) {
      const t = st.talkback?.target ?? null;
      if (t !== target) answers = undefined;   // new address: not measured yet
      target = t;
      render();
      testBtn.disabled = !target;
      offBtn.disabled = !target;
      if (!edited && document.activeElement !== fUrl) fUrl.value = target ?? suggestTalkback(st.cameras);
    },
    /** Reachability of the speaker, measured by the hub every 5 s (id "vog") */
    setSystem(s: SystemInfo) {
      answers = speakerAnswers(target, s.reach.vog);
      render();
    },
  };
}
