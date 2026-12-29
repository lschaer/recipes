/*
 * Mandatory login for the recipe site.
 *
 * Load after supabase-js. This file:
 *   - creates window.sb, the only Supabase client on the site
 *   - covers the page with a sign-in overlay until someone is signed in
 *   - fires "authready" on window once someone is signed in
 *   - fires "authlocked" on window when the session ends
 *   - signs out when any [data-sign-out] element is clicked
 *
 * The overlay only hides the interface. The recipes themselves are protected by
 * the database, which refuses requests without a valid session.
 */
(() => {
  "use strict";

  const SUPABASE_URL = "https://ysrvbbecbqwiuthphnfk.supabase.co";
  // Publishable key: meant to be public.
  const SUPABASE_KEY = "sb_publishable_8dt1fN6NAxlA3YvqjWqkxg_NeKhxay7";
  const CONTACT = "contact@luciusschaerer.space";
  const MIN_PASSWORD = 8;

  // ---------- overlay ----------
  const style = document.createElement("style");
  style.textContent = `
    .auth {
      position: fixed; inset: 0; z-index: 1000; overflow: auto;
      display: flex; padding: 24px 16px;
      background: var(--bg); color: var(--text);
    }
    .auth-box { width: 100%; max-width: 340px; margin: auto; }
    .auth-brand { font: 500 24px/1 var(--sans); letter-spacing: -0.03em; color: var(--muted); margin-bottom: 32px; }
    .auth-brand i { font-style: normal; color: var(--accent); }
    .auth h1 { font: 600 28px/1.15 var(--sans); letter-spacing: -0.03em; margin-bottom: 24px; }
    .auth label { display: block; font-size: 14px; color: var(--muted); margin-bottom: 16px; }
    .auth input {
      display: block; width: 100%; margin-top: 6px; padding: 12px 16px;
      font-size: 16px; color: var(--text);
      background: var(--surface); border: 1px solid var(--field); border-radius: 999px;
    }
    .auth input:focus-visible { outline-offset: 0; }
    .auth .primary { margin-top: 8px; }
    .auth-msg { font-size: 14px; margin-bottom: 16px; }
    .auth-msg:empty { display: none; }
    .auth-msg.error { color: var(--danger); }
    .auth-alt { margin-top: 20px; text-align: center; }
    .auth-alt .text-btn { padding: 8px; }
    .auth-access { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--line); color: var(--muted); font-size: 14px; text-align: center; }
    .auth-access a { color: var(--accent); }
    .auth-access a:hover { text-decoration: underline; }
  `;
  document.head.append(style);

  const overlay = document.createElement("div");
  overlay.className = "auth";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "auth-title");
  overlay.innerHTML = `
    <div class="auth-box" hidden>
      <div class="auth-brand">recipes<i>.</i></div>
      <h1 id="auth-title"></h1>
      <p class="auth-msg" role="status"></p>
      <form>
        <label data-field="email">Email
          <input name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" />
        </label>
        <label data-field="password"><span></span>
          <input name="password" type="password" />
        </label>
        <button class="primary" type="submit"></button>
      </form>
      <div class="auth-alt"><button class="text-btn" type="button"></button></div>
      <p class="auth-access">Need access?<br />
        <a href="mailto:${CONTACT}?subject=${encodeURIComponent("Access to recipes")}">${CONTACT}</a>
      </p>
    </div>`;
  document.body.append(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  const box = $(".auth-box"), form = $("form"), msg = $(".auth-msg");
  const submit = $(".primary"), alt = $(".auth-alt button");

  const MODES = {
    signin: { title: "Sign in", submit: "Sign in", alt: "Forgot password?", email: true, password: "Password" },
    forgot: { title: "Reset password", submit: "Send reset link", alt: "Back to sign in", email: true },
    newpassword: { title: "Choose a password", submit: "Save password", password: `New password (at least ${MIN_PASSWORD} characters)` },
  };
  let mode = "signin";

  function say(text, isError = false) {
    msg.textContent = text;
    msg.classList.toggle("error", isError);
  }

  function setBusy(busy) {
    submit.disabled = busy;
    submit.textContent = busy ? "One moment…" : MODES[mode].submit;
  }

  function show(nextMode, text = "", isError = false) {
    mode = nextMode;
    const m = MODES[mode];
    $("h1").textContent = m.title;
    $("[data-field=email]").hidden = !m.email;
    form.email.required = !!m.email;
    $("[data-field=password]").hidden = !m.password;
    $("[data-field=password] span").textContent = m.password || "";
    form.password.required = !!m.password;
    form.password.minLength = mode === "newpassword" ? MIN_PASSWORD : 0;
    form.password.autocomplete = mode === "newpassword" ? "new-password" : "current-password";
    form.password.value = "";
    alt.parentElement.hidden = !m.alt;
    alt.textContent = m.alt || "";
    $(".auth-access").hidden = mode === "newpassword";
    setBusy(false);
    say(text, isError);
    box.hidden = false;
    setLocked(true);
    (m.email && !form.email.value ? form.email : m.password ? form.password : form.email).focus();
  }

  // While locked, the page behind the overlay can't be focused or read by screen readers.
  function setLocked(locked) {
    overlay.hidden = !locked;
    document.body.style.overflow = locked ? "hidden" : "";
    for (const el of document.body.children) {
      if (el !== overlay && !/^(SCRIPT|STYLE)$/.test(el.tagName)) el.inert = locked;
    }
  }
  setLocked(true); // stays blank until we know whether there is a session

  if (!window.supabase?.createClient) {
    show("signin", "The login couldn't be loaded. Check your connection and any content blocker, then reload the page.", true);
    form.hidden = alt.parentElement.hidden = true;
    return;
  }

  // ---------- links from emails ----------
  // Read these before creating the client, which removes them from the address bar.
  const link = new URLSearchParams(location.hash.slice(1));
  let needsPassword = link.has("access_token") && ["invite", "recovery"].includes(link.get("type"));
  let linkProblem = "";
  if (link.has("error") || link.has("error_code")) {
    linkProblem = "This link is no longer valid. Use “Forgot password?” to get a new one.";
    history.replaceState(null, "", location.pathname + location.search);
  } else if (needsPassword) {
    linkProblem = "This link didn't work. Use “Forgot password?” to get a new one.";
  }

  // ---------- session ----------
  const sb = (window.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY));
  let userId = null; // set while the page is unlocked
  let signingOut = false;

  function unlock(session) {
    if (userId === session.user.id) return; // e.g. the tab regained focus
    userId = session.user.id;
    form.reset();
    setLocked(false);
    window.dispatchEvent(new CustomEvent("authready"));
  }

  function lock(text = "", isError = false) {
    const wasOpen = userId !== null;
    userId = null;
    if (wasOpen) window.dispatchEvent(new CustomEvent("authlocked"));
    show("signin", text, isError);
  }

  function onAuth(event, session) {
    if (event === "PASSWORD_RECOVERY") needsPassword = true;
    if (session) {
      if (!needsPassword) unlock(session);
      else if (mode !== "newpassword" || box.hidden) show("newpassword");
    } else if (event === "INITIAL_SESSION") {
      needsPassword = false;
      lock(linkProblem, !!linkProblem);
    } else if (event === "SIGNED_OUT") {
      needsPassword = false;
      if (signingOut) lock("You're signed out.");
      else if (userId) lock("Your session has ended. Please sign in again.");
      else if (mode === "newpassword") lock("Your session has ended. Please open the link again.", true);
    }
  }

  // Wait for the page's own scripts, so none of them can miss "authready".
  const domReady = new Promise((resolve) => {
    if (document.readyState !== "loading") resolve();
    else document.addEventListener("DOMContentLoaded", resolve, { once: true });
  });
  // Handled outside the callback: supabase-js can deadlock if it is called from inside it.
  sb.auth.onAuthStateChange((event, session) => {
    domReady.then(() => setTimeout(() => onAuth(event, session), 0));
  });

  async function signOut() {
    if (signingOut) return;
    signingOut = true;
    try {
      // "local": other devices stay signed in.
      const { error } = await sb.auth.signOut({ scope: "local" });
      if (error) throw error;
    } catch {
      // Offline, for example: still forget the session on this device.
      localStorage.removeItem(sb.auth.storageKey);
      location.reload();
      return;
    }
    setTimeout(() => {
      if (userId) lock("You're signed out.");
      signingOut = false;
    }, 50);
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-sign-out]")) signOut();
  });

  // ---------- form ----------
  function explain(error) {
    switch (error.code) {
      case "invalid_credentials": return "Wrong email or password.";
      case "email_not_confirmed": return "Please confirm your email address first, using the link we sent you.";
      case "user_banned": return "This account has been blocked.";
      case "same_password": return "Please choose a password you haven't used here before.";
      case "weak_password": return "Please choose a stronger password.";
      case "over_request_rate_limit":
      case "over_email_send_rate_limit": return "Too many attempts. Please wait a while and try again.";
    }
    if (error.name === "AuthSessionMissingError") return "This link has expired. Reload the page and request a new one.";
    if (error.name === "AuthRetryableFetchError") return "Can't reach the server. Check your connection and try again.";
    return `Something went wrong: ${error.message}`;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitted = mode;
    const email = form.email.value.trim();
    const password = form.password.value;
    say("");
    setBusy(true);
    try {
      if (submitted === "signin") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error; // on success, SIGNED_IN unlocks the page
      } else if (submitted === "forgot") {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        if (error) throw error;
        show("signin", "If there's an account for this address, a reset link is on its way.");
      } else {
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw error;
        const { data } = await sb.auth.getSession();
        needsPassword = false;
        if (data.session) unlock(data.session);
        else lock("Password saved. Please sign in.");
      }
    } catch (error) {
      say(explain(error), true);
    } finally {
      setBusy(false);
    }
  });

  alt.addEventListener("click", () => show(mode === "signin" ? "forgot" : "signin"));
})();
