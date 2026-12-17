import { useEffect, useRef, useState } from "react";
import { X, Sun, Moon, UserRound, Play, Trophy } from "lucide-react";
export type Profile = { username: string; nickname: string; avatar: number };
import avatars from "./avatars.json";
export function Portrait({ index }: { index: number }) {
  const { name, x, y, size, id } = avatars[index] || avatars[0];
  return (
    <i
      className="portrait"
      role="img"
      aria-label={name}
      style={{
        backgroundImage: "url(/portraits/" + id + ".jpg)",
        backgroundSize: 19800 / size + "% " + 9100 / size + "%",
        backgroundPosition:
          ((x - size / 2) * 100) / (198 - size) +
          "% " +
          ((y - size / 2) * 100) / (91 - size) +
          "%",
      }}
    />
  );
}
export function Controls({
  user,
  ready,
}: {
  user: Profile | null;
  ready: boolean;
}) {
  const [light, toggle] = useState(localStorage.theme === "light"),
    [register, switchMode] = useState(false),
    [msg, message] = useState(""),
    [busy, lock] = useState(false),
    [avatar, choose] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    document.body.classList.toggle("light", light);
    localStorage.theme = light ? "light" : "dark";
  }, [light]);
  async function send(action: string, data: object) {
    lock(true);
    message("");
    try {
      const r = await fetch("/api/" + action, {
        method: action === "profile" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw Error(await r.text());
      localStorage.denAuth = String(Date.now());
      location.reload();
    } catch (e) {
      message((e as Error).message);
      lock(false);
    }
  }
  return (
    <>
      <button
        aria-label="Change theme"
        className="circle"
        onClick={() => toggle(!light)}
      >
        {light ? <Moon /> : <Sun />}
      </button>
      <button
        className="circle"
        aria-label="Account"
        disabled={!ready}
        onClick={() => {
          choose(user?.avatar || 0);
          message("");
          dialog.current?.showModal();
        }}
      >
        {user ? <Portrait index={user.avatar} /> : <UserRound />}
        <span>{user ? "Profile" : "Sign in"}</span>
      </button>
      <dialog ref={dialog} className="account">
        <button
          className="exit"
          aria-label="Close account"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2>
          {user ? "Your profile" : register ? "Create account" : "Sign in"}
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(user ? "profile" : register ? "auth/register" : "auth/login", {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              avatar,
            });
          }}
        >
          {user ? (
            <>
              <p>@{user.username}</p>
              <label>
                Display name
                <input
                  name="nickname"
                  required
                  maxLength={25}
                  defaultValue={user.nickname}
                />
              </label>
              <div className="avatarTitle">
                Profile icon{" "}
                <span aria-live="polite">{avatars[avatar]?.name}</span>
              </div>
              <div
                className="avatars"
                role="group"
                aria-label="Choose a game character"
              >
                {avatars.map((a, i) => (
                  <button
                    type="button"
                    title={a.name}
                    aria-label={a.name}
                    aria-pressed={avatar === i}
                    key={i}
                    onClick={() => choose(i)}
                  >
                    <Portrait index={i} />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p>
                {register
                  ? "Your guest library and wishlist will move into this account on this server."
                  : "Sign in to your GamingDen account on this server."}
              </p>
              <label>
                Username
                <input
                  autoComplete="username"
                  required
                  name="username"
                  pattern="[a-zA-Z0-9_]{3,24}"
                  title="3–24 letters, digits or underscores"
                />
              </label>
              <label>
                Password
                <input
                  autoComplete={register ? "new-password" : "current-password"}
                  type="password"
                  required
                  minLength={10}
                  maxLength={128}
                  name="password"
                />
              </label>
              {register && (
                <small>
                  Use a unique password with at least 10 characters. No password
                  recovery.
                </small>
              )}
            </>
          )}
          {msg && <p role="alert">{msg}</p>}
          <button className="primary" disabled={busy}>
            {user ? "Save profile" : register ? "Register" : "Sign in"}
          </button>
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              message("");
              user ? send("auth/logout", {}) : switchMode(!register);
            }}
          >
            {user
              ? "Sign out"
              : register
                ? "Back to sign in"
                : "Create account"}
          </button>
        </form>
      </dialog>
    </>
  );
}
export type Info = {
  summary?: string;
  studio?: string;
  release?: string;
  genres?: string[];
  screens?: string[];
  video?: string;
};
function Trailer({ url, id }: { url: string; id: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const v = ref.current!;
    let cancel = false,
      stop = () => {};
    if (
      !url.includes(".m3u8") ||
      v.canPlayType("application/vnd.apple.mpegurl")
    )
      v.src = url;
    else
      import("hls.js")
        .then(({ default: Hls }) => {
          if (cancel) return;
          if (!Hls.isSupported()) return fail(true);
          const player = new Hls();
          player.on(Hls.Events.ERROR, (_, d) => {
            if (d.fatal) fail(true);
          });
          player.loadSource(url);
          player.attachMedia(v);
          stop = () => player.destroy();
        })
        .catch(() => fail(true));
    return () => {
      cancel = true;
      stop();
    };
  }, [url]);
  return failed ? (
    <small>Playback unavailable</small>
  ) : (
    <video controls autoPlay playsInline ref={ref} onError={() => fail(true)} />
  );
}
export function Gallery({ info, id }: { info: Info; id: number }) {
  const [view, change] = useState(-2);
  return (
    <div className="gallery">
      <small>
        {[info.studio, info.genres?.join(" · ")].filter(Boolean).join(" • ")}
      </small>
      <p>{info.summary}</p>
      {view === -1 && info.video && <Trailer url={info.video} id={id} />}
      {view >= 0 && (
        <img
          src={"/artwork/" + id + "/" + view}
          alt="Selected gameplay screenshot"
        />
      )}
      <div className="film">
        {info.video && (
          <button type="button" onClick={() => change(view === -1 ? -2 : -1)}>
            <Play />
            Trailer
          </button>
        )}
        {info.screens?.map((s, i) => (
          <button
            type="button"
            key={s}
            onClick={() => change(view === i ? -2 : i)}
          >
            <img
              loading="lazy"
              src={"/artwork/" + id + "/" + i}
              onError={(e) => (e.currentTarget.parentElement!.hidden = true)}
              alt={"Screenshot " + (i + 1)}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
export function Milestones({ values }: { values: number[] }) {
  return (
    <>
      <h2>Milestones</h2>
      <div className="badges">
        {[
          "Start a library",
          "Finish 3 games",
          "Log 50 hours",
          "Rate 5 games",
          "Explore 4 genres",
        ].map((s, i) => {
          const goal = [1, 3, 50, 5, 4][i],
            v = values[i];
          return (
            <div key={s} className={v >= goal ? "earned" : ""}>
              <Trophy />
              <b>{s}</b>
              <progress max={goal} value={v} />
              <small>
                {v >= goal ? "Unlocked" : Number(v.toFixed(1)) + " / " + goal}
              </small>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function Alerts({ signedIn }: { signedIn: boolean }) {
  const [state, set] = useState("loading"),
    [msg, say] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    if (signedIn)
      fetch("/api/alerts")
        .then((r) => r.json())
        .then((x) => set(x.enabled ? "enabled" : x.available ? "email" : "off"))
        .catch(() => set("off"));
  }, [signedIn]);
  async function submit(data: object) {
    lock(true);
    say("");
    try {
      const r = await fetch("/api/alerts", {
        method: state === "enabled" ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw Error(await r.text());
      const result = await r.json();
      set(result.enabled ? "enabled" : result.sent ? "code" : "email");
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <details className="alerts">
      <summary>
        Wishlist price alerts {state === "enabled" ? "· On" : ""}
      </summary>
      {!signedIn ? (
        <p>Sign in to manage email alerts.</p>
      ) : state === "off" ? (
        <p>
          Email delivery is disabled on this server. You can still check prices
          in Deals.
        </p>
      ) : state === "loading" ? (
        <p>Checking settings…</p>
      ) : (
        <>
          <p>
            {state === "enabled"
              ? "You’ll receive an email when a tracked US store price drops."
              : state === "code"
                ? "Enter the six-digit code sent to your email. It expires in ten minutes."
                : "Receive email when the listed store price drops after its first hourly check. You can turn alerts off here."}
          </p>
          <form
            key={state}
            onSubmit={(e) => {
              e.preventDefault();
              submit(Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            {state !== "enabled" && (
              <input
                type={state === "email" ? "email" : "text"}
                required
                name={state}
                placeholder={
                  state === "email" ? "Email address" : "Verification code"
                }
                aria-label={state}
                maxLength={state === "email" ? 254 : 6}
              />
            )}
            <button disabled={busy}>
              {state === "enabled"
                ? "Turn off alerts"
                : state === "code"
                  ? "Confirm email"
                  : "Send code"}
            </button>
            {state === "code" && (
              <button
                type="button"
                onClick={() => {
                  set("email");
                  say("");
                }}
              >
                Start over
              </button>
            )}
          </form>
          <small role="status">{msg}</small>
        </>
      )}
    </details>
  );
}
