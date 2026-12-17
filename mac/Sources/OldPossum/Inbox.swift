import AppKit

/// The task inbox folder the Mac app watches (Settings, Your records, "Watch a
/// task inbox folder"). It reads every `*_possum_inbox.json` in the folder and
/// hands them to the page, which merges them into the post as letters
/// (js/inbox.js). It reads on launch, soon after anything in the folder
/// changes, on waking from sleep, and every few minutes, because synced
/// folders (Google Drive, OneDrive) don't always say when a file changes.
///
/// Only the folder's path is kept (in the app's defaults); the feeds' text goes
/// straight to the page and nowhere else.
final class InboxWatcher {
    typealias Deliver = (_ files: [[String: Any]], _ folderName: String, _ picked: Bool) -> Void

    private static let key = "inboxFolder"
    private(set) var folder: URL?
    private var source: DispatchSourceFileSystemObject?
    private var timer: Timer?
    private var pending: DispatchWorkItem?
    private let deliver: Deliver

    init(deliver: @escaping Deliver) {
        self.deliver = deliver
        if let path = UserDefaults.standard.string(forKey: Self.key) {
            folder = URL(fileURLWithPath: path, isDirectory: true)
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.refresh()
        }
        timer = Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in self?.refresh() }
        watch()
    }

    /// Choose the folder (a sheet on the main window), then read it.
    func choose(for window: NSWindow?) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Watch This Folder"
        panel.message = "Choose the folder your task inbox writes to. Its files end in _possum_inbox.json."
        if let folder { panel.directoryURL = folder }
        let chosen: (NSApplication.ModalResponse) -> Void = { [weak self] response in
            guard response == .OK, let url = panel.url, let self else { return }
            self.folder = url
            UserDefaults.standard.set(url.path, forKey: Self.key)
            self.watch()
            self.read(picked: true)
        }
        if let window { panel.beginSheetModal(for: window, completionHandler: chosen) } else { chosen(panel.runModal()) }
    }

    /// Stop watching.
    func forget() {
        folder = nil
        UserDefaults.standard.removeObject(forKey: Self.key)
        watch()
        deliver([], "", false)
    }

    /// The page asked: always answer, even with no folder (so it can tidy up).
    func read(picked: Bool = false) {
        guard let folder else { deliver([], "", false); return }
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let files = Self.feeds(in: folder)
            DispatchQueue.main.async { self?.deliver(files, folder.lastPathComponent, picked) }
        }
    }

    /// On a change, a wake or the timer: only if there's a folder.
    private func refresh() {
        if folder != nil { read() }
    }

    /// The feed files in a folder: name, text and when each last changed (ms).
    static func feeds(in folder: URL) -> [[String: Any]] {
        let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey, .isRegularFileKey]
        guard let urls = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]) else { return [] }
        return urls.compactMap { url -> [String: Any]? in
            let name = url.lastPathComponent
            guard name.range(of: #"_possum_inbox(\s*\(\d+\))?\.json$"#, options: [.regularExpression, .caseInsensitive]) != nil,
                  let values = try? url.resourceValues(forKeys: Set(keys)), values.isRegularFile == true,
                  (values.fileSize ?? 0) < 2_000_000,
                  let data = try? Data(contentsOf: url), let text = String(data: data, encoding: .utf8) else { return nil }
            let modified = ((values.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000).rounded()
            return ["name": name, "text": text, "modified": modified]
        }
    }

    /// Hear about files being added, replaced or removed in the folder.
    private func watch() {
        source?.cancel()
        source = nil
        guard let folder else { return }
        let fd = open(folder.path, O_EVTONLY)
        guard fd >= 0 else { return }
        let src = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .rename, .delete, .extend, .attrib], queue: .main)
        src.setEventHandler { [weak self] in self?.soon() }
        src.setCancelHandler { close(fd) }
        src.resume()
        source = src
    }

    /// Writers often touch a file several times in a row: wait for them to finish.
    private func soon() {
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.refresh() }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: work)
    }
}
