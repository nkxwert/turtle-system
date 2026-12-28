// Only unacknowledged operations survive closing the tab. Nothing here can
// authenticate to the API. The decryption key comes from the active login.
const prefix = "mission:pending:";
const fallback = "missionPending";
const encode = (bytes) => btoa(String.fromCharCode(...bytes));
const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function claim(name) {
  if (!navigator.locks) return () => {};
  // Release automatically when the document goes away. Other live tabs
  // must not retry or cancel an operation owned by this one.
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise((release) => resolve(release));
      })
      .catch(reject);
  });
}

export async function createOutbox(session) {
  let key;
  try {
    key = await crypto.subtle.importKey(
      "raw",
      decode(session.key),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
  } catch {
    /* Older browsers retain tab-only recovery. */
  }
  const scope = prefix + session?.scope + ":";
  let current, release;
  function finish() {
    try {
      if (current) localStorage.removeItem(current);
    } catch {}
    try {
      sessionStorage.removeItem(fallback);
    } catch {}
    release?.();
    current = release = null;
  }
  async function keep(body) {
    try {
      if (!key) throw Error();
      const name = scope + body.op;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        new TextEncoder().encode(JSON.stringify(body)),
      );
      release = await claim(name);
      if (!release) throw Error();
      current = name;
      localStorage.setItem(
        name,
        JSON.stringify({
          expires: session.expires,
          iv: encode(iv),
          data: encode(new Uint8Array(ciphertext)),
        }),
      );
      return true;
    } catch {
      release?.();
      current = release = null;
      try {
        sessionStorage.setItem(fallback, JSON.stringify(body));
      } catch {}
      return false;
    }
  }
  async function restore(round) {
    let skipped = false;
    try {
      const draft = JSON.parse(sessionStorage.getItem(fallback));
      if (draft) {
        if (draft.round === round) return { draft };
        sessionStorage.removeItem(fallback);
        skipped = true;
      }
    } catch {}
    if (!key) return { skipped };
    let names;
    try {
      names = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
    } catch {
      return { skipped };
    }
    for (const name of names) {
      let unlock;
      try {
        const item = JSON.parse(localStorage.getItem(name));
        if (!item) continue;
        if (item.expires <= Date.now()) {
          localStorage.removeItem(name);
          continue;
        }
        if (!name.startsWith(scope)) continue;
        unlock = await claim(name);
        if (!unlock) continue;
        if (!localStorage.getItem(name)) continue;
        const plain = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: decode(item.iv) },
          key,
          decode(item.data),
        );
        const draft = JSON.parse(new TextDecoder().decode(plain));
        if (
          name !== scope + draft.op ||
          !["save", "delete"].includes(draft.action)
        )
          continue;
        if (draft.round !== round) {
          localStorage.removeItem(name);
          skipped = true;
          continue;
        }
        current = name;
        release = unlock;
        unlock = null;
        return { draft };
      } catch {
        /* Ignore damaged data without blocking other drafts. */
      } finally {
        unlock?.();
      }
    }
    return { skipped };
  }
  return { keep, finish, restore };
}
