import React, { useEffect, useState, useRef } from "react";

// PC Timer System — upgraded "surprise" version (syntax fixes)
// - Wall layout (4 on left wall, 3 on right)
// - Per-station custom timer, start/stop, extend (+5 min)
// - 60s warning + final alert (sound + browser notification)
// - Add / edit kid's name, quick-assign from recent names
// - Persistent via localStorage, session history log, export CSV
// - Compact admin controls and kiosk (read-only) toggle

const STORAGE_KEY = "eppl_pc_timers_v2";
const HISTORY_KEY = "eppl_pc_history_v2";

function makeInitialStations() {
  // positions represent the physical layout: first 4 are left wall, next 3 are right wall
  return Array.from({ length: 7 }).map((_, i) => ({
    id: i + 1,
    name: "",
    minutes: 45,
    timeLeft: 0, // seconds
    active: false,
    warningSent: false,
  }));
}

export default function PCTimerSystem() {
  const [stations, setStations] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : makeInitialStations();
    } catch (e) {
      return makeInitialStations();
    }
  });

  const [history, setHistory] = useState(() => {
    try {
      const stored = localStorage.getItem(HISTORY_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch (e) {
      return [];
    }
  });

  const [recentNames, setRecentNames] = useState([]);
  const [kioskMode, setKioskMode] = useState(false); // kiosk: read-only, for patrons
  const tickRef = useRef(null);

  // Save to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stations));
  }, [stations]);

  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  }, [history]);

  // Timer tick
  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = setInterval(() => {
      setStations((prev) =>
        prev.map((s) => {
          if (s.active && s.timeLeft > 0) {
            const newLeft = s.timeLeft - 1;
            const willWarn = newLeft <= 60 && !s.warningSent && newLeft > 0; // last minute warning
            const hitZero = newLeft === 0;
            if (willWarn) {
              notify(`Station ${s.id} — 1 minute left for ${s.name || "patron"}`);
              playBeep();
            }
            if (hitZero) {
              notify(`Station ${s.id} time is up for ${s.name || "patron"}`);
              playBeep(1.2);
              // record history
              addHistoryEntry(s);
            }
            return { ...s, timeLeft: newLeft, warningSent: s.warningSent || willWarn };
          }
          return s;
        })
      );
    }, 1000);

    return () => clearInterval(tickRef.current);
  }, []);

  // Notification helper
  function notify(message) {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification("Library Gaming Lounge", { body: message });
    } else if (typeof Notification !== "undefined" && Notification.permission !== "denied") {
      Notification.requestPermission().then((perm) => {
        if (perm === "granted") new Notification("Library Gaming Lounge", { body: message });
      });
    }
    // fallback: console and visible in UI via flashing color
    console.log("notify:", message);
  }

  // Simple beep using WebAudio
  function playBeep(freq = 880) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      o.stop(ctx.currentTime + 0.65);
    } catch (e) {
      // ignore
    }
  }

  function startStation(id) {
    setStations((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, active: true, timeLeft: (s.timeLeft > 0 ? s.timeLeft : s.minutes * 60), warningSent: false }
          : s
      )
    );
  }

  function stopStation(id, record = false) {
    setStations((prev) => prev.map((s) => (s.id === id ? { ...s, active: false } : s)));
    if (record) {
      const s = stations.find((x) => x.id === id);
      if (s) addHistoryEntry({ ...s, endedEarly: true });
    }
  }

  function resetStation(id) {
    setStations((prev) =>
      prev.map((s) => (s.id === id ? { ...s, active: false, timeLeft: 0, warningSent: false } : s))
    );
  }

  function extendStation(id, minutes = 5) {
    setStations((prev) =>
      prev.map((s) => (s.id === id ? { ...s, timeLeft: s.timeLeft + minutes * 60 } : s))
    );
  }

  function updateStationField(id, field, value) {
    setStations((prev) => prev.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
  }

  function addHistoryEntry(s) {
    const entry = {
      id: s.id,
      name: s.name,
      minutesAssigned: s.minutes,
      endedAt: new Date().toISOString(),
    };
    setHistory((h) => [entry, ...h].slice(0, 200));
  }

  function setNameQuick(id, name) {
    updateStationField(id, "name", name);
    setRecentNames((r) => [name, ...r.filter((n) => n !== name)].slice(0, 6));
  }

  function exportHistoryCSV() {
    const rows = [
      ["station_id", "name", "minutes_assigned", "ended_at"],
      ...history.map((h) => [h.id, h.name, h.minutesAssigned, h.endedAt]),
    ];

    // build CSV with proper escaping
    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pc_history_${new Date().toISOString()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const formatTime = (sec) => {
    if (!sec || sec <= 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  // Simple two-column wall layout: left (4), right (3)
  const left = stations.slice(0, 4);
  const right = stations.slice(4);

  return (
    <div className="p-4 font-sans">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Gaming Lounge — PC Timer System</h1>
        <div className="flex gap-2 items-center">
          <button
            className="px-3 py-1 border rounded" onClick={() => { setKioskMode(!kioskMode); }}
            title="Toggle kiosk (patron) mode — disables editing"
          >{kioskMode ? "Kiosk: ON" : "Kiosk: OFF"}</button>
          <button className="px-3 py-1 border rounded" onClick={() => exportHistoryCSV()}>Export History</button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-6 grid grid-rows-4 gap-3">
          {left.map((s) => (
            <StationCard
              key={s.id}
              station={s}
              kioskmode={kioskMode}
              recentNames={recentNames}
              onStart={() => startStation(s.id)}
              onStop={() => stopStation(s.id, true)}
              onReset={() => resetStation(s.id)}
              onExtend={() => extendStation(s.id, 5)}
              onChangeField={(f, v) => updateStationField(s.id, f, v)}
              onQuickName={(n) => setNameQuick(s.id, n)}
            />
          ))}
        </div>

        <div className="col-span-6 grid grid-rows-3 gap-3">
          {right.map((s) => (
            <StationCard
              key={s.id}
              station={s}
              kioskmode={kioskMode}
              recentNames={recentNames}
              onStart={() => startStation(s.id)}
              onStop={() => stopStation(s.id, true)}
              onReset={() => resetStation(s.id)}
              onExtend={() => extendStation(s.id, 5)}
              onChangeField={(f, v) => updateStationField(s.id, f, v)}
              onQuickName={(n) => setNameQuick(s.id, n)}
            />
          ))}
        </div>
      </div>

      <div className="mt-6">
        <h2 className="font-semibold">Session History (recent)</h2>
        <div className="max-h-32 overflow-auto mt-2 text-sm">
          {history.length === 0 && <div className="text-muted">No history yet.</div>}
          {history.map((h, i) => (
            <div key={i} className="flex justify-between p-2 border-b">
              <div>Station {h.id} — {h.name || 'patron'}</div>
              <div>{new Date(h.endedAt).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StationCard({ station: s, kioskmode, recentNames, onStart, onStop, onReset, onExtend, onChangeField, onQuickName }) {
  // status color
  const statusClass = s.active ? (s.timeLeft <= 30 ? "ring-2 ring-red-400" : "ring-2 ring-green-400") : "ring-1 ring-gray-200";

  return (
    <div className={`p-3 rounded-2xl bg-white shadow-sm flex flex-col justify-between ${statusClass}`}>
      <div>
        <div className="flex justify-between items-center">
          <div className="text-lg font-bold">Station {s.id}</div>
          <div className="text-xs text-gray-600">Assigned: {s.minutes}m</div>
        </div>

        <div className="mt-2">
          <input
            disabled={kioskmode}
            className="w-full border rounded px-2 py-1 mb-2"
            placeholder="Patron name"
            value={s.name}
            onChange={(e) => onChangeField("name", e.target.value)}
          />

          <div className="flex gap-2 mb-2">
            {recentNames.slice(0, 4).map((n) => (
              <button key={n} onClick={() => onQuickName(n)} className="text-xs px-2 py-1 border rounded">{n}</button>
            ))}
          </div>

          <div className="text-2xl font-mono">{formatTimeForCard(s.timeLeft, s.minutes)}</div>
          <div className="text-sm text-gray-500">{s.active ? (s.timeLeft > 0 ? "Running" : "Finished") : "Stopped"}</div>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <button disabled={kioskmode} onClick={onStart} className="flex-1 px-3 py-1 rounded bg-green-500 text-white">Start</button>
        <button onClick={onStop} className="flex-1 px-3 py-1 rounded bg-yellow-500 text-white">End</button>
        <button disabled={kioskmode} onClick={onExtend} className="px-3 py-1 rounded bg-blue-500 text-white">+5m</button>
        <button onClick={onReset} className="px-2 py-1 rounded bg-gray-200">Reset</button>
      </div>

     
    </div>
  );
}

function formatTimeForCard(timeLeft, assignedMinutes) {
  if (!timeLeft || timeLeft <= 0) return `${assignedMinutes}:00`;
  const m = Math.floor(timeLeft / 60);
  const s = timeLeft % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
