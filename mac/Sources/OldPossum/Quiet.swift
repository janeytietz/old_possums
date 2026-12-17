import Foundation

/// "Quiet my Mac": Do Not Disturb while you're in a meeting (and, if you like,
/// while you focus). Apps can't switch a Focus themselves, but the person's own
/// shortcuts can, and the `shortcuts` command runs them. So they make two once,
/// in the Shortcuts app (Set Focus: Do Not Disturb on until turned off / off),
/// and the web app tells us their names.
///
/// Names are passed to `shortcuts` as a single argument, never through a shell.
final class Quiet {
    private(set) var isOn = false
    private var offName = ""
    private static let tool = URL(fileURLWithPath: "/usr/bin/shortcuts")

    /// Turn quiet on or off. Asking for what's already so does nothing, so the
    /// web app can call this on every change.
    func set(_ on: Bool, onName: String, offName: String) {
        guard on != isOn else { return }
        if on {
            guard Quiet.valid(onName), Quiet.valid(offName) else { return }
            self.offName = offName
            isOn = true
            Quiet.run(onName)
        } else {
            isOn = false
            let name = self.offName.isEmpty ? offName : self.offName
            if Quiet.valid(name) { Quiet.run(name) }
        }
    }

    /// Quitting while quiet: turn Do Not Disturb back off first, so it isn't
    /// left on with nothing to turn it off. Waits a few seconds at most.
    func restore() {
        guard isOn else { return }
        isOn = false
        if Quiet.valid(offName) { Quiet.run(offName, wait: 5) }
    }

    static func valid(_ name: String) -> Bool {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return !trimmed.isEmpty && trimmed.count <= 80
    }

    private static func run(_ name: String, wait: TimeInterval = 0) {
        let process = Process()
        process.executableURL = tool
        process.arguments = ["run", name]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { return }
        guard wait > 0 else { return }
        let deadline = Date().addingTimeInterval(wait)
        while process.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.05) }
    }

    /// The names of the person's shortcuts, so Settings can say whether theirs are there.
    static func list(_ done: @escaping ([String]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            let process = Process()
            process.executableURL = tool
            process.arguments = ["list"]
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = FileHandle.nullDevice
            var names: [String] = []
            if (try? process.run()) != nil {
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                names = String(decoding: data, as: UTF8.self)
                    .split(whereSeparator: \.isNewline)
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { !$0.isEmpty }
            }
            DispatchQueue.main.async { done(names) }
        }
    }
}
