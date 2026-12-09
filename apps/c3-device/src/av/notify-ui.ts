/**
 * „Link aufs Handy“: Empfänger verwalten, die bei jedem Start (sobald der Tunnel steht) die öffentliche Adresse bekommen.
 * Über die ntfy-App (Push, kostenlos, keine Telefonnummer nötig).
 */
import { api } from './hub';
import { btn, h } from './dom';

interface Recipient {
  id: string; kind: 'ntfy'; label: string; topic: string; subscribe?: string;
  role: 'team' | 'publikum'; auto: boolean;
  last: null | { ok: boolean; at: number; error?: string };
}

export function buildNotify() {
  const list = h('div');
  const msgEl = h('div');
  const el = h('section', {}, h('h2', {}, 'Link aufs Handy'), list, msgEl);
  let tunnelUrl: string | null = null;

  const show = (text: string, kind: 'ok' | 'err' | 'note' = 'note') => msgEl.replaceChildren(text ? h('div', { class: kind }, text) : '');
  const time = (t: number) => new Date(t * 1000).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });

  async function refresh() {
    const rs = await api<Recipient[]>('/api/notify').catch(() => []);
    list.replaceChildren(...(rs.length ? rs.map(row) : [h('div', { class: 'note' },
      'Noch kein Empfänger. Die öffentliche Adresse wird bei jedem Start automatisch an die eingetragenen Handys geschickt.')]));
  }

  function row(r: Recipient) {
    const auto = h('input', { type: 'checkbox', title: 'bei jedem Start automatisch senden' }) as HTMLInputElement;
    auto.checked = r.auto;
    auto.addEventListener('change', () => void api(`/api/notify/${r.id}`, 'PATCH', { auto: auto.checked }));
    const role = h('select', { title: 'Team: alle Links · Publikum: nur Zuschauer-Link' });
    for (const [v, l] of [['team', 'Team'], ['publikum', 'Publikum']]) role.append(h('option', { value: v }, l));
    role.value = r.role;
    role.addEventListener('change', () => void api(`/api/notify/${r.id}`, 'PATCH', { role: role.value }));
    const status = r.last
      ? h('small', { class: r.last.ok ? 'ok' : 'err' }, r.last.ok ? `✓ gesendet ${time(r.last.at)}` : `✕ ${r.last.error ?? 'Fehler'}`)
      : null;
    const sendBtn = btn('Senden', async () => {
      sendBtn.disabled = true;
      try {
        const res = await api<Recipient['last']>(`/api/notify/${r.id}/send`, 'POST');
        show(res?.ok ? 'Gesendet.' : `Fehler: ${res?.error}`, res?.ok ? 'ok' : 'err');
      } catch (e) { show((e as Error).message, 'err'); }
      sendBtn.disabled = false;
      void refresh();
    }, 'btn small');
    sendBtn.disabled = !tunnelUrl;
    const parts: (Node | string)[] = [
      h('div', { class: 'cam' },
        h('span', {}, '🔔'),
        h('div', { class: 'meta' }, h('b', {}, r.label || 'ntfy-App'), h('small', {}, `ntfy · Thema ${r.topic}`), status),
        h('div', { class: 'acts' }, sendBtn,
          btn('✕', () => { if (confirm('Empfänger entfernen?')) void api(`/api/notify/${r.id}`, 'DELETE').then(refresh); }, 'btn small danger', 'entfernen'))),
      h('div', { class: 'row' }, role, h('label', { class: 'note' }, auto, ' automatisch bei jedem Start')),
    ];
    if (r.subscribe) {
      const qr = h('div', { class: 'qr small', title: 'Mit dem Handy scannen → in der ntfy-App abonnieren' });
      fetch(`/api/notify/${r.id}/qr.svg`).then((x) => x.text()).then((svg) => { if (svg.startsWith('<svg')) qr.innerHTML = svg; }).catch(() => {});
      parts.push(h('details', {}, h('summary', { class: 'note' }, 'Am Handy einrichten'),
        h('div', { class: 'note' }, 'ntfy-App installieren (Android/iOS), dann diesen Code scannen oder in der App „+“ → Thema eintragen:'),
        qr, h('div', { class: 'note' }, r.topic)));
    }
    return h('div', {}, ...parts);
  }

  // ───────── Formular ─────────
  const form = h('div', { class: 'form', hidden: true });
  const fLabel = h('input', { placeholder: 'z. B. Markus' }) as HTMLInputElement;
  const fRole = h('select');
  for (const [v, l] of [['team', 'Team (alle Links)'], ['publikum', 'Publikum (nur Zuschauen)']]) fRole.append(h('option', { value: v }, l));
  const fAuto = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  const helpNtfy = h('div', { class: 'note' }, 'Es wird ein geheimes Thema erzeugt. Danach am Handy die ntfy-App installieren und das Thema abonnieren (QR-Code erscheint in der Liste).');
  const formMsg = h('div');
  const saveBtn = btn('Speichern', () => void save(), 'btn primary');

  form.append(
    h('label', { class: 'f' }, h('span', {}, 'Name'), fLabel),
    helpNtfy,
    h('label', { class: 'f' }, h('span', {}, 'bekommt'), fRole),
    h('label', { class: 'note' }, fAuto, ' bei jedem Start automatisch senden'),
    h('div', { class: 'note' }, 'Hinweis: Die Nachricht enthält den Link mit Zugangsschlüssel und läuft über ntfy.sh.'),
    formMsg,
    h('div', { class: 'row' }, saveBtn, btn('Abbrechen', () => { form.hidden = true; })),
  );

  async function save() {
    saveBtn.disabled = true;
    formMsg.replaceChildren();
    try {
      const r = await api<Recipient>('/api/notify', 'POST', {
        kind: 'ntfy', label: fLabel.value.trim(), role: fRole.value, auto: fAuto.checked,
      });
      form.hidden = true;
      fLabel.value = '';
      show(r.last ? (r.last.ok ? 'Gespeichert und Link gesendet.' : `Gespeichert, aber Senden fehlgeschlagen: ${r.last.error}`)
        : 'Gespeichert. Der Link wird geschickt, sobald der Tunnel steht.', r.last && !r.last.ok ? 'err' : 'ok');
      void refresh();
    } catch (e) {
      formMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message));
    } finally {
      saveBtn.disabled = false;
    }
  }

  el.append(h('div', { class: 'row' }, btn('＋ Handy hinzufügen', () => { form.hidden = !form.hidden; })), form);
  void refresh();

  return {
    el,
    /** Bei neuer Tunnel-Adresse neu laden (automatischer Versand ist dann gelaufen) */
    setTunnel(url: string | null) {
      if (url === tunnelUrl) return;
      tunnelUrl = url;
      setTimeout(() => void refresh(), url ? 4000 : 0);
    },
  };
}
