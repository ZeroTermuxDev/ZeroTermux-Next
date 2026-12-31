// Sessions destination — mirrors app/SessionsTab.kt: AI sessions first (they
// are the way back to a live conversation), then local sessions by last use,
// then SSH sessions. Rows close in place after the same confirmation the
// terminal page asks; long-press/right-click starts the shared selection whose
// one action closes every selected session.

import {
  h, appIcon, centeredList, groupHeading, textButton, confirmDialog, toast,
} from "../ui.js";
import { t, tp, relativeTime, facts } from "../i18n.js";
import { invalidate, store } from "../store.js";
import { onPageLeave } from "../lifecycle.js";
import { can, supports } from "../backend.js";
import { navigate } from "../router.js";
import { setTopbarTitle, setTopbarActions, renderShell } from "../shell.js";
import {
  mountPage, emptyView, distributionIcon, sshHostIcon, sshEndpoint,
  loggedFallback,
} from "./common.js";

const backend = () => store.backend;

let selection = null; // Set<"env:key"|"ssh:key"> | null
let closingSelection = false;

function selKey(s) {
  return `${s.kind === "ssh" ? "ssh" : "env"}:${s.key}`;
}

function toggle(key) {
  selection = new Set(selection);
  if (selection.has(key)) selection.delete(key); else selection.add(key);
  if (selection.size === 0) selection = null;
  invalidate("sessions");
}

export function sessionsPage() {
  onPageLeave(() => { selection = null; });
  return mountPage(async () => {
    const b = backend();
    const [sessions, envs, hosts] = await Promise.all([
      can(b, "sessions") ? b.listSessions() : Promise.resolve([]),
      can(b, "environments") ? b.listEnvironments().catch(loggedFallback([])) : Promise.resolve([]),
      can(b, "ssh") ? b.listSshHosts().catch(loggedFallback([])) : Promise.resolve([]),
    ]);
    // AI sessions: the phone partitions by chat state; the web asks the same
    // question through aiChatHistory when the transport offers it.
    let aiKeys = new Set();
    if (supports(b, "ai/chat")) {
      const checks = await Promise.all(sessions
        .filter((s) => s.kind === "environment")
        .map(async (s) => {
          try {
            const chat = await b.aiChatHistory(s.key);
            return chat?.entries?.length ? s.key : null;
          } catch (_) {
            return null;
          }
        }));
      aiKeys = new Set(checks.filter(Boolean));
    } else {
      aiKeys = new Set(sessions.filter((s) => s.connection === "ai").map((s) => s.key));
    }
    const local = sessions
      .filter((s) => s.kind === "environment")
      .sort((a, b2) => (b2.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0));
    const sshSessions = sessions.filter((s) => s.kind === "ssh");
    const envById = new Map(envs.map((e) => [e.id, e]));
    const hostById = new Map(hosts.map((host) => [host.id, host]));
    return view({ local, sshSessions, aiKeys, envById, hostById });
  });
}

function view({ local, sshSessions, aiKeys, envById, hostById }) {
  const now = Date.now();
  if (selection) {
    const live = new Set([...local, ...sshSessions].map(selKey));
    for (const key of selection) if (!live.has(key)) selection.delete(key);
    if (!selection.size) selection = null;
  }
  const selecting = selection != null;

  if (local.length === 0 && sshSessions.length === 0) {
    setTopbarTitle(null);
    setTopbarActions(null);
    renderShell();
    return h("div", { class: "zt-page" }, emptyView({
      iconName: "ic_terminal",
      title: t("no_sessions"),
      message: t("no_sessions_body"),
      action: textButton(t("back_to_environments"), () => navigate("/environments"), { tone: "primary" }),
    }));
  }

  const aiGroup = local.filter((s) => aiKeys.has(s.key));
  const plainGroup = local.filter((s) => !aiKeys.has(s.key));
  const children = [];

  const localRow = (s) => {
    const env = envById.get(s.environmentId);
    if (!env) return null;
    const key = selKey(s);
    const selected = selecting ? selection.has(key) : null;
    const name = facts(env.name, t("session_number", s.number));
    const row = h("div", {
      class: `zt-session-row ${selected === true ? "is-selected" : ""}`,
      role: "button", tabindex: 0,
    });
    const mark = h("span", { class: "zt-select-space" });
    if (selected !== null) {
      mark.className = `zt-select ${selected ? "is-checked" : ""}`;
      mark.setAttribute("role", "checkbox");
      mark.setAttribute("aria-checked", String(selected));
    }
    row.append(
      distributionIcon(env.distribution, { size: 40 }),
      h("div", { class: "zt-env-row-main" },
        h("div", { class: "zt-env-row-name", text: name }),
        aiKeys.has(s.key) ? aiLine(s) : null,
        h("div", { class: "zt-env-row-meta zt-mono", text: s.directory ?? "" }),
        s.lastCommand ? h("div", { class: "zt-env-row-meta zt-mono", text: `$ ${s.lastCommand}` }) : null,
        h("div", { class: "zt-env-row-meta", text: relativeTime(s.lastActiveAt ?? s.openedAt, now) })),
      h("div", { class: "zt-env-row-trail" },
        selected === null ? closeButton(s) : mark));
    bindRow(row, key, selected, () => navigate(`/terminal/${encodeURIComponent(s.key)}`));
    return h("div", { class: "zt-session-row-wrap" }, row);
  };

  const groups = [
    [t("ai_sessions"), aiGroup],
    [t("local_sessions"), plainGroup],
  ];
  for (const [heading, group] of groups) {
    if (!group.length) continue;
    children.push(groupHeading(heading));
    children.push(h("div", { class: "zt-row-group" }, group.map(localRow).filter(Boolean)));
  }

  if (sshSessions.length) {
    children.push(groupHeading(t("my_ssh_sessions")));
    const sshGroup = h("div", { class: "zt-row-group" });
    children.push(sshGroup);
    for (const s of sshSessions) {
      const host = hostById.get(s.sshHostId);
      if (!host) continue;
      const key = selKey(s);
      const selected = selecting ? selection.has(key) : null;
      const name = facts(host.name || sshEndpoint(host), t("session_number", s.number));
      const row = h("div", {
        class: `zt-session-row zt-ssh-session ${selected === true ? "is-selected" : ""}`,
        role: "button", tabindex: 0,
      });
      const mark = h("span", { class: "zt-select-space" });
      if (selected !== null) {
        mark.className = `zt-select ${selected ? "is-checked" : ""}`;
        mark.setAttribute("role", "checkbox");
        mark.setAttribute("aria-checked", String(selected));
      }
      row.append(
        sshHostIcon(host, { size: 40 }),
        h("div", { class: "zt-env-row-main" },
          h("div", { class: "zt-env-row-name", text: name }),
          h("div", { class: "zt-env-row-meta zt-mono", text: sshEndpoint(host) }),
          h("div", { class: "zt-env-row-meta", text: relativeTime(s.lastActiveAt ?? s.openedAt, now) })),
        h("div", { class: "zt-env-row-trail" },
          selected === null ? closeButton(s) : mark));
      bindRow(row, key, selected, () => navigate(`/terminal/${encodeURIComponent(s.key)}`));
      sshGroup.append(h("div", { class: "zt-session-row-wrap" }, row));
    }
  }

  // Top bar and batch bar mirror the phone: count as title while selecting.
  if (selecting) {
    const count = selection.size;
    setTopbarTitle(tp("selection_count", count, count));
    setTopbarActions(textButton(t("exit_selection"), () => { selection = null; invalidate("sessions"); }, { tone: "muted" }));
  } else {
    setTopbarTitle(null);
    setTopbarActions(null);
  }
  renderShell();

  const page = h("div", { class: "zt-page zt-sessions" }, centeredList(children));
  if (selecting) {
    page.append(batchBar());
  }
  return page;
}

function aiLine(s) {
  // The sessions page cannot see live chat status cheaply; the mock's chat state
  // is reflected through aiChatHistory on open. Show the generic AI mark.
  return h("div", { class: "zt-env-row-meta zt-ai-line" },
    appIcon("ic_ai", "zt-icon is-small"),
    h("span", { text: s.connection === "ai" ? t("ai_session_idle") : t("ai_sessions") }));
}

/** Closing a session needs operate rights on sessions and the transport's sessions/close. */
function canClose() {
  return can(backend(), "sessions", "operate") && supports(backend(), "sessions/close");
}

function bindRow(row, key, selected, onOpen) {
  if (selected !== null) {
    row.addEventListener("click", () => toggle(key));
    return;
  }
  let consumed = false;
  row.addEventListener("click", () => { if (!consumed) onOpen(); });
  if (!canClose()) return;

  // A touch can fire both the long-press timer and contextmenu, then a click.
  let timer;
  const cancel = () => clearTimeout(timer);
  const select = () => {
    cancel();
    if (consumed || !row.isConnected) return;
    consumed = true;
    toggle(key);
  };
  row.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".zt-row-close")) return;
    e.preventDefault();
    select();
  });
  row.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".zt-row-close")) return;
    cancel();
    timer = setTimeout(select, 550);
  });
  for (const event of ["pointerup", "pointerleave", "pointercancel"]) row.addEventListener(event, cancel);
}

function closeButton(s) {
  if (!canClose()) return h("span", { class: "zt-select-space" });
  const btn = h("button", {
    class: "icon-button zt-row-close", type: "button",
    attrs: { "aria-label": t("close_session") },
  }, appIcon("ic_close"));
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await requestClose(s);
  });
  return btn;
}

async function aiIsActive(s) {
  if (s.kind !== "environment" || !supports(backend(), "ai/chat")) return false;
  const chat = await backend().aiChatHistory(s.key).catch(loggedFallback(null));
  return chat?.status === "awaiting" || chat?.status === "thinking" || chat?.status === "compacting";
}

async function requestClose(s) {
  const running = s.runningProgram;
  const aiActive = await aiIsActive(s);
  const confirmed = await confirmDialog({
    title: t("close_session_confirm", s.number),
    body: aiActive ? t("ai_close_session_body") : running ? t("close_session_running", running) : null,
    confirmLabel: t("close_session"),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await backend().closeSession(s.key);
    invalidate("sessions");
  } catch (error) {
    toast(error?.message || t("err_generic"), { error: true });
  }
}

function batchBar() {
  const keys = [...selection];
  const bar = h("div", { class: "zt-batch-bar" },
    h("span", { class: "zt-batch-count", text: tp("selection_count", keys.length, keys.length) }),
    h("div", { class: "zt-batch-actions" },
      textButton(t("close"), closeSelected, { tone: "danger", iconName: "ic_close" })));
  return bar;
}

async function closeSelected() {
  if (closingSelection || !selection?.size || !canClose()) return;
  const batch = selection;
  closingSelection = true;
  try {
    // A program may have started or a selected session may have ended since the last push.
    const targets = (await backend().listSessions()).filter((s) => batch.has(selKey(s)));
    const unchanged = () => selection === batch && batch.size === targets.length;
    if (!unchanged()) return;
    const running = await Promise.all(targets.map((s) => s.runningProgram || aiIsActive(s)));
    const busy = running.filter(Boolean).length;
    if (!unchanged()) return;
    if (busy) {
      const confirmed = await confirmDialog({
        title: tp("close_sessions_confirm", targets.length, targets.length),
        body: tp("close_sessions_busy", busy, busy),
        confirmLabel: t("close"),
        danger: true,
      });
      if (!confirmed || !unchanged()) return;
    }
    selection = null;
    for (const session of targets) await backend().closeSession(session.key);
  } catch (error) {
    toast(error?.message || t("err_generic"), { error: true });
  } finally {
    closingSelection = false;
    invalidate("sessions");
  }
}

export const sessionsRoute = {
  title: () => t("sessions"),
  parent: null,
  render: sessionsPage,
};
