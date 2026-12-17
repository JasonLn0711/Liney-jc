import { useEffect, useState } from "react";
import { KeyRound, Plus, ShieldCheck } from "lucide-react";
import { lineyEngine } from "../lib/engine";
import { useAppTranslation } from "../lib/i18n";
import "./AgentAccess.css";

type Room = { id: string; name: string; kind: string };
type Policy = {
  name: string;
  scope: "read" | "draft";
  dm: boolean;
  group: boolean;
  include: string[];
  exclude: string[];
  id?: string;
  revision?: string;
};
type Snapshot = { profile: string; clients: Policy[]; rooms: Room[] };
type Action = "create" | "update" | "rotate" | "revoke";
const initial: Policy = { name: "Codex", scope: "read", dm: false, group: false, include: [], exclude: [] };

export function AgentAccess() {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const off = lineyEngine.on((e) => {
      if (["event.history.lock", "auth.logged_out", "engine.closed"].includes(e.type ?? "")) setLocked(true);
      if (e.type === "event.history.unlock") setLocked(false);
    });
    return () => {
      off();
    };
  }, []);
  return locked ? null : <AccessManager />;
}

function AccessManager() {
  const { t } = useAppTranslation();
  const [data, setData] = useState<Snapshot>();
  const [edit, setEdit] = useState<Policy>();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [notice, setNotice] = useState("");
  const failure = t("รีเฟรชเพื่อตรวจสอบสิทธิ์ก่อนลองใหม่");
  const refresh = () => lineyEngine.request<Snapshot>("clients.list").then(setData);
  useEffect(() => {
    let active = true;
    lineyEngine
      .request<Snapshot>("clients.list")
      .then((d) => {
        if (active) setData(d);
      })
      .catch(() => {
        if (active) setNotice(failure);
      });
    return () => {
      active = false;
    };
  }, [failure]);
  function start(policy?: Policy) {
    setPending(undefined);
    setNotice("");
    setQuery("");
    setEdit(policy);
    setToken("");
  }
  const labels = {
    create: t("สร้างคีย์"),
    update: t("บันทึกสิทธิ์"),
    rotate: t("เปลี่ยนคีย์"),
    revoke: t("ยกเลิกสิทธิ์"),
  };
  async function submit(action: Action) {
    if (!data || !edit || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await lineyEngine.request<{ token?: string }>("clients." + action, {
        ...edit,
        profile: data.profile,
      });
      start();
      setToken(res.token ?? "");
      setNotice(res.token ? t("คัดลอกตอนนี้ คีย์จะไม่แสดงอีก") : t("อัปเดตแล้ว"));
      await refresh();
    } catch {
      setPending(undefined);
      setNotice(failure);
    } finally {
      setBusy(false);
    }
  }
  const byType = (r: Room) => (r.kind === "dm" ? edit?.dm : r.kind === "group" ? edit?.group : false);
  const allowed = (r: Room) => !edit?.exclude.includes(r.id) && (byType(r) || edit?.include.includes(r.id));
  const rooms = data?.rooms ?? [];
  const matches = rooms.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));
  const count = rooms.filter(allowed).length;
  const read = t("อ่านเท่านั้น");
  const draft = t("อ่านและร่าง");
  const dm = t("แชตส่วนตัวทั้งหมด");
  const group = t("ทุกกลุ่ม");
  const cancel = t("ยกเลิก");
  const summary = (p: Policy) =>
    [p.scope === "draft" ? draft : read, p.dm ? dm : "", p.group ? group : ""].filter(Boolean).join(" · ");
  function toggle(r: Room, checked: boolean) {
    if (!edit) return;
    const include = edit.include.filter((id) => id !== r.id),
      exclude = edit.exclude.filter((id) => id !== r.id);
    if (checked && !byType(r)) include.push(r.id);
    if (!checked) exclude.push(r.id);
    setEdit({ ...edit, include, exclude });
  }
  return (
    <section className="agent-access">
      <header>
        <KeyRound size={17} />
        <strong>{t("คีย์เอเจนต์")}</strong>
        {!edit && !token && (
          <button
            disabled={busy}
            onClick={() => {
              setNotice("");
              void refresh().catch(() => setNotice(failure));
            }}
          >
            {t("รีเฟรช")}
          </button>
        )}
      </header>
      {notice && <p role="status">{notice}</p>}
      {token ? (
        <div className="agent-actions">
          <button
            className="strong"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(token);
                setNotice(t("คัดลอกแล้ว โปรดระวังประวัติคลิปบอร์ด"));
              } catch {
                setNotice(t("คัดลอกไม่สำเร็จ"));
              }
            }}
          >
            {t("คัดลอก")} LINEY_TOKEN
          </button>
          <button onClick={() => start()}>{t("เสร็จสิ้น")}</button>
        </div>
      ) : !edit ? (
        <>
          <p>{t("หนึ่งคีย์ต่อเครื่องมือ ผู้ถือคีย์ใช้สิทธิ์ได้ คีย์รายห้องแยกกัน")}</p>
          {data?.clients.map((p) => (
            <button className="agent-item" key={p.id} disabled={busy} onClick={() => start(p)}>
              <b>{p.name}</b>
              <span>{summary(p)}</span>
            </button>
          ))}
          <button
            disabled={!data || busy}
            onClick={() => start({ ...initial, name: data?.clients.length ? "" : "Codex" })}
          >
            <Plus size={15} />
            {t("เพิ่มเอเจนต์")}
          </button>
        </>
      ) : pending ? (
        <div role="group">
          <strong>
            {labels[pending]} · {edit.name}
          </strong>
          {pending === "rotate" || pending === "revoke" ? (
            <p>{t("คีย์ปัจจุบันจะใช้ไม่ได้ทันที ร่างยังอยู่ในแอป")}</p>
          ) : (
            <>
              <p>
                {summary(edit)} · {count} {t("แชต")}
              </p>
              {(edit.dm || edit.group) && <p>{t("รวมแชตประเภทนี้ในอนาคต")}</p>}
              <div className="agent-rooms">
                {rooms.filter(allowed).map((r) => (
                  <div key={r.id}>
                    {r.name} · {r.kind}
                  </div>
                ))}
              </div>
              <p>{t("เครื่องมืออ่านประวัติในเครื่องและอาจส่งให้ AI ภายนอก การส่งต้องยืนยันในแอป")}</p>
            </>
          )}
          <div className="agent-actions">
            <button disabled={busy} onClick={() => setPending(undefined)}>
              {cancel}
            </button>
            <button disabled={busy} className="strong" onClick={() => void submit(pending)}>
              <ShieldCheck size={15} />
              {t("ยืนยัน")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <input
            type="text"
            placeholder="Codex"
            aria-label={t("ชื่อเอเจนต์")}
            value={edit.name}
            maxLength={48}
            onChange={(e) => setEdit({ ...edit, name: e.target.value })}
          />
          <select
            aria-label={t("สิทธิ์")}
            value={edit.scope}
            onChange={(e) => setEdit({ ...edit, scope: e.target.value === "draft" ? "draft" : "read" })}
          >
            <option value="read">{read}</option>
            <option value="draft">{draft}</option>
          </select>
          <p>{t("เลือกทีละแชตหรือรวมประเภทและแชตใหม่ ยกเลิกการเลือกเพื่อยกเว้น")}</p>
          {(["dm", "group"] as const).map((key) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={edit[key]}
                onChange={(e) => setEdit({ ...edit, [key]: e.target.checked })}
              />
              {key === "dm" ? dm : group}
            </label>
          ))}
          <input
            type="search"
            aria-label={t("ค้นหาแชต")}
            placeholder={t("ค้นหาแชต")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="agent-rooms">
            {matches.map((r) => (
              <label key={r.id}>
                <input type="checkbox" checked={!!allowed(r)} onChange={(e) => toggle(r, e.target.checked)} />
                <span>{r.name}</span>
                <small>{r.kind}</small>
              </label>
            ))}
          </div>
          <p>
            {count} / {rooms.length} · {t("ไม่รวมแชตที่ซ่อน")}
          </p>
          <div className="agent-actions">
            <button onClick={() => start()}>{cancel}</button>
            {edit.id && (
              <>
                <button
                  onClick={() => {
                    setEdit(data!.clients.find((c) => c.id === edit.id));
                    setPending("rotate");
                  }}
                >
                  {labels.rotate}
                </button>
                <button
                  className="danger"
                  onClick={() => {
                    setEdit(data!.clients.find((c) => c.id === edit.id));
                    setPending("revoke");
                  }}
                >
                  {labels.revoke}
                </button>
              </>
            )}
            <button
              className="strong"
              disabled={!edit.name.trim() || (!edit.id && !count && !edit.dm && !edit.group)}
              onClick={() => setPending(edit.id ? "update" : "create")}
            >
              {edit.id ? labels.update : labels.create}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
