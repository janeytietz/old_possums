import Foundation

/// What the web app reports about the timer (js/native.js sends it on change).
/// While running, `endsAt` (ms since 1970) lets the menu bar count down on its
/// own without a message every second.
struct TimerState {
    var phase = "focus"            // focus / short / long
    var phaseLabel = "Focus"
    var running = false
    var remaining = 25 * 60_000.0  // ms, exact when paused
    var endsAt = 0.0               // ms since 1970, when running
    var toggleLabel = "Start focus"
    var countsUp = false           // deep focus and meetings show time spent, not time left
    var total = 25 * 60_000.0      // ms, the length of the phase (for counting up)
    var raw: [String: Any] = [:]   // passed through to the scene window as-is

    init() {}

    init(_ body: [String: Any]) {
        raw = body
        phase = body["phase"] as? String ?? "focus"
        phaseLabel = body["phaseLabel"] as? String ?? "Focus"
        running = body["running"] as? Bool ?? false
        remaining = (body["remaining"] as? NSNumber)?.doubleValue ?? 0
        endsAt = (body["endsAt"] as? NSNumber)?.doubleValue ?? 0
        toggleLabel = body["toggleLabel"] as? String ?? (running ? "Pause" : "Start")
        countsUp = body["countsUp"] as? Bool ?? false
        total = (body["total"] as? NSNumber)?.doubleValue ?? 0
    }

    /// Milliseconds left right now.
    var left: Double {
        running && endsAt > 0 ? max(0, endsAt - Date().timeIntervalSince1970 * 1000) : remaining
    }

    /// What the clock shows: time left, or time spent for deep focus and meetings.
    var shown: Double { countsUp ? max(0, total - left) : left }

    /// "18:24", or "1:05:00" for long ones. No emojis, just the time.
    var clock: String {
        let total = Int((shown / 1000).rounded(countsUp ? .down : .up))
        let h = total / 3600, m = (total % 3600) / 60, s = total % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
    }

    /// This session's tasks, for the menu: id, title, done.
    var session: [(id: String, title: String, done: Bool)] {
        (raw["session"] as? [[String: Any]] ?? []).compactMap { t in
            guard let id = t["id"] as? String, let title = t["title"] as? String else { return nil }
            return (id, title, t["done"] as? Bool ?? false)
        }
    }
    /// The task you're on (the first unfinished one), if any.
    var taskId: String { raw["taskId"] as? String ?? "" }
    /// Timer lengths in minutes: "focus", "short", "long".
    func minutes(_ which: String) -> Int {
        ((raw["durations"] as? [String: Any])?[which] as? NSNumber)?.intValue ?? ["focus": 25, "short": 5, "long": 15][which] ?? 25
    }

    /// Paused part way through (not running, not a fresh phase): the possum dozes.
    var paused: Bool { !running && !(raw["fresh"] as? Bool ?? true) }

    /// The words beside the possum in the menu bar: the time while focusing or
    /// paused (its face says which), "Break 4:12" on a break, nothing when idle.
    var menuTitle: String {
        if running { return phase == "focus" ? clock : phase == "meeting" ? "Meeting \(clock)" : "Break \(clock)" }
        return paused ? clock : ""
    }

    /// "12:03 left", or "40:12 so far" when counting up.
    var clockLine: String { countsUp ? "\(clock) so far" : "\(clock) left" }

    /// The whole state in words, for VoiceOver.
    var spoken: String {
        if running { return "\(phaseLabel), \(clockLine)" }
        return paused ? "Paused, \(phaseLabel), \(clockLine)" : "Old Possum, ready"
    }
}
