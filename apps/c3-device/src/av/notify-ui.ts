/**
 * „Link aufs Handy“: Empfänger verwalten, die bei jedem Start (sobald der Tunnel steht) die öffentliche Adresse bekommen.
 * WhatsApp (Nummer + CallMeBot-Key) oder ntfy-App (Push, keine Nummer nötig).
 */
import { api } from './hub';
import { btn, h } from './dom';

interface Recipient {
  id: string; kind: 'whatsapp' | 'ntfy'; label: string; phone: string; topic: string; subscribe?: string;
  role: 'team' | 'publikum'; auto: boolean;
  last: null | { ok: boolean; at: number; error?: string };
}

const CALLMEBOT_HELP = 'https://www.callmebot.com/blog/free-api-whatsapp-messages/';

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
        h('span', {}, r.kind === 'whatsapp' ? '💬' : '🔔'),
        h('div', { class: 'meta' }, h('b', {}, r.label || (r.kind === 'whatsapp' ? r.phone : 'ntfy-App')),
          h('small', {}, r.kind === 'whatsapp' ? `WhatsApp ${r.phone}` : `ntfy · Thema ${r.topic}`), status),
        h('div', { class: 'acts' }, sendBtn,
          btn('✕', () => { if (confirm('Empfänger entfernen?')) void api(`/api/notify/${r.id}`, 'DELETE').then(refresh); }, 'btn small danger', 'entfernen'))),
      h('div', { class: 'row' }, role, h('label', { class: 'note' }, auto, ' automatisch bei jedem Start')),
    ];
    if (r.kind === 'ntfy' && r.subscribe) {
      const qr = h('div', { class: 'qr small', title: 'Mit dem Handy scannen → in der ntfy-App abonnieren' });
      fetch(`/api/notify/${r.id}/qr.svg`).then((x) => x.text()).then((svg) => { if (svg.startsWith('<svg')) qr.innerHTML = svg; }).catch(() => {});
      parts.push(h('details', {}, h('summary', { class: 'note' }, 'Am Handy einrichten'),
        h('div', { class: 'note' }, 'ntfy-App installieren (Android/iOS), dann diesen Code scannen oder in der App „+“ → Thema eintragen:'),
        qr, h('div', { class: 'note' }, r.topic)));
    }
    return h('div', {}, ...parts);
  }

  // ───────── Formular ─────────
  let kind: 'whatsapp' | 'ntfy' = 'whatsapp';
  const form = h('div', { class: 'form', hidden: true });
  const seg = h('div', { class: 'seg' });
  const fLabel = h('input', { placeholder: 'z. B. Markus' }) as HTMLInputElement;
  const fPhone = h('input', { type: 'tel', placeholder: '+43 664 1234567', autocomplete: 'tel' }) as HTMLInputElement;
  const fKey = h('input', { placeholder: 'API-Key von CallMeBot', autocomplete: 'off' }) as HTMLInputElement;
  const fRole = h('select');
  for (const [v, l] of [['team', 'Team (alle Links)'], ['publikum', 'Publikum (nur Zuschauen)']]) fRole.append(h('option', { value: v }, l));
  const fAuto = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  const rowPhone = h('label', { class: 'f' }, h('span', {}, 'Handynummer'), fPhone);
  const rowKey = h('label', { class: 'f' }, h('span', {}, 'API-Key'), fKey);
  const helpWa = h('div', { class: 'note' }, 'Einmalig am Handy: dem CallMeBot-Kontakt per WhatsApp die Freigabe-Nachricht schicken – ',
    h('a', { href: CALLMEBOT_HELP, target: '_blank', rel: 'noopener' }, 'Anleitung mit aktueller Nummer'),
    '. Die Antwort enthält den API-Key.');
  const helpNtfy = h('div', { class: 'note' }, 'Es wird ein geheimes Thema erzeugt. Danach am Handy die ntfy-App installieren und das Thema abonnieren (QR-Code erscheint in der Liste).');
  const formMsg = h('div');
  const saveBtn = btn('Speichern', () => void save(), 'btn primary');

  function setKind(k: typeof kind) {
    kind = k;
    for (const b of Array.from(seg.children)) b.classList.toggle('on', (b as HTMLElement).dataset.k === k);
    rowPhone.hidden = rowKey.hidden = helpWa.hidden = k !== 'whatsapp';
    helpNtfy.hidden = k !== 'ntfy';
  }
  for (const [k, l] of [['whatsapp', 'WhatsApp'], ['ntfy', 'ntfy-App (Push)']] as const) {
    const b = btn(l, () => setKind(k));
    b.dataset.k = k;
    seg.append(b);
  }
  form.append(
    h('div', { class: 'row' }, seg),
    h('label', { class: 'f' }, h('span', {}, 'Name'), fLabel),
    rowPhone, rowKey, helpWa, helpNtfy,
    h('label', { class: 'f' }, h('span', {}, 'bekommt'), fRole),
    h('label', { class: 'note' }, fAuto, ' bei jedem Start automatisch senden'),
    h('div', { class: 'note' }, 'Hinweis: Die Nachricht enthält den Link mit Zugangsschlüssel und läuft über den jeweiligen Dienst.'),
    formMsg,
    h('div', { class: 'row' }, saveBtn, btn('Abbrechen', () => { form.hidden = true; })),
  );
  setKind('whatsapp');

  async function save() {
    saveBtn.disabled = true;
    formMsg.replaceChildren();
    try {
      const r = await api<Recipient>('/api/notify', 'POST', {
        kind, label: fLabel.value.trim(), phone: fPhone.value, apikey: fKey.value, role: fRole.value, auto: fAuto.checked,
      });
      form.hidden = true;
      fLabel.value = fPhone.value = fKey.value = '';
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
