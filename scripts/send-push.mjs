// Top Player training-reminder sender. Runs on a schedule in GitHub
// Actions (free, no Blaze). Reads push subscriptions from Firestore,
// and sends "היום יש לך אימון! היכנס כדי להתחיל!" via FCM HTTP v1 to
// users whose training day and time match now (their timezone).
//
// The Firebase service-account JSON comes ONLY from the
// FIREBASE_SERVICE_ACCOUNT_JSON environment variable (a GitHub Actions
// secret). It must never be committed to the repo or sent in chat.
//
// DRY_RUN=1 prints what would be sent without sending or writing.

import crypto from "node:crypto";

const PROJECT_ID = "top-player-9180a";
const DRY_RUN = process.env.DRY_RUN === "1";
const WINDOW_MINUTES = 7; // cron runs every 5 min; allow a little slack

function b64url(buf) {
  return Buffer.from(buf).toString("base64url");
}

async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  const jwt = `${unsigned}.${b64url(signer.sign(sa.private_key))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  return (await res.json()).access_token;
}

function fieldValue(v) {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fieldValue);
  return undefined;
}

async function listSubscriptions(accessToken) {
  const docs = [];
  let pageToken = "";
  do {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/pushSubscriptions?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ""}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw new Error(`firestore list failed: ${res.status}`);
    const data = await res.json();
    for (const doc of data.documents || []) {
      const f = doc.fields || {};
      docs.push({
        name: doc.name,
        uid: fieldValue(f.uid),
        token: fieldValue(f.token),
        days: fieldValue(f.days) || [],
        time: fieldValue(f.time) || "17:00",
        timezone: fieldValue(f.timezone) || "Asia/Jerusalem",
        enabled: fieldValue(f.enabled) === true,
        lastSentDate: fieldValue(f.lastSentDate) || "",
      });
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);
  return docs;
}

// Current day-of-week, HH:MM and date key in a timezone.
export function localNow(timezone, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit",
    hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return { day, minutes: hour * 60 + minute, dateKey: `${get("year")}-${get("month")}-${get("day")}` };
}

export function isDue(sub, now = new Date()) {
  if (!sub.enabled || !sub.token) return false;
  const local = localNow(sub.timezone || "Asia/Jerusalem", now);
  if (!sub.days.includes(local.day)) return false;
  if (sub.lastSentDate === local.dateKey) return false;
  const [h, m] = String(sub.time).split(":").map(Number);
  const target = (h || 0) * 60 + (m || 0);
  return local.minutes >= target && local.minutes < target + WINDOW_MINUTES;
}

async function patchDoc(accessToken, name, fields) {
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${k}`).join("&");
  const res = await fetch(`https://firestore.googleapis.com/v1/${name}?${mask}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) console.error(`patch failed: ${res.status}`);
}

async function deleteDoc(accessToken, name) {
  await fetch(`https://firestore.googleapis.com/v1/${name}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

async function sendPush(accessToken, sub) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token: sub.token,
        notification: { title: "Top Player", body: "היום יש לך אימון! היכנס כדי להתחיל!" },
        webpush: {
          fcm_options: { link: "https://top-player.vercel.app/?workout=today" },
          notification: { icon: "https://top-player.vercel.app/icons/icon.svg", tag: "top-player-training" },
        },
        data: { url: "./?workout=today" },
      },
    }),
  });
  return res;
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    console.log("FIREBASE_SERVICE_ACCOUNT_JSON secret is not set yet; nothing to send. See PUSH-SETUP.md.");
    return;
  }
  const sa = JSON.parse(raw);
  const accessToken = await getAccessToken(sa);
  const subs = await listSubscriptions(accessToken);
  const due = subs.filter((s) => isDue(s));
  console.log(`subscriptions: ${subs.length}, due now: ${due.length}, dry_run: ${DRY_RUN}`);
  for (const sub of due) {
    if (DRY_RUN) {
      console.log(`would send to uid=${sub.uid} time=${sub.time} tz=${sub.timezone}`);
      continue;
    }
    const res = await sendPush(accessToken, sub);
    if (res.ok) {
      const local = localNow(sub.timezone || "Asia/Jerusalem");
      await patchDoc(accessToken, sub.name, { lastSentDate: { stringValue: local.dateKey } });
      console.log(`sent to uid=${sub.uid}`);
    } else {
      const body = await res.text();
      console.error(`send failed for uid=${sub.uid}: ${res.status}`);
      if (body.includes("UNREGISTERED") || body.includes("INVALID_ARGUMENT")) {
        await deleteDoc(accessToken, sub.name);
        console.log(`removed stale subscription uid=${sub.uid}`);
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
