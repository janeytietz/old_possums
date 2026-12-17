import AppKit

/// The possum in the menu bar, with the countdown beside it ("18:24", "Break 4:12",
/// nothing before you start) and a small menu. The possum is drawn from the
/// woodcut's own ink lines (tools/art-src/menubar/make_menubar.py) as template
/// images, so macOS tints it for light and dark; it dozes, eyes shut, when paused.
final class StatusBar: NSObject, NSMenuDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let awake = StatusBar.icon("menubar-head")
    private let asleep = StatusBar.icon("menubar-head-asleep")

    private static func icon(_ name: String) -> NSImage? {
        guard let image = NSImage(named: name) else { return nil }
        image.isTemplate = true
        return image
    }
    private var state = TimerState()
    private var ticker: Timer?
    private let menu = NSMenu()
    private let toggleItem = NSMenuItem(title: "Start focus", action: nil, keyEquivalent: "")
    private let widgetItem = NSMenuItem(title: "Show the scene window", action: nil, keyEquivalent: "")
    private let phaseItem = NSMenuItem(title: "", action: nil, keyEquivalent: "")
    private let onShowApp: () -> Void
    private let onToggleWidget: () -> Void
    private let onToggle: () -> Void
    private let onSkip: () -> Void
    private let isWidgetOpen: () -> Bool
    private let onAddTask: (String) -> Void
    private let onToggleTask: (String) -> Void
    private let onSetMinutes: (String, Int) -> Void

    /// Choices for each length (minutes); the current one is added if it isn't here.
    private static let lengths: [(key: String, name: String, options: [Int])] = [
        ("focus", "Focus", [15, 20, 25, 30, 45, 50, 60, 90]),
        ("short", "Short break", [3, 5, 10, 15]),
        ("long", "Long break", [10, 15, 20, 30]),
    ]

    init(onShowApp: @escaping () -> Void, onToggleWidget: @escaping () -> Void, onToggle: @escaping () -> Void,
         onSkip: @escaping () -> Void, isWidgetOpen: @escaping () -> Bool,
         onAddTask: @escaping (String) -> Void, onToggleTask: @escaping (String) -> Void,
         onSetMinutes: @escaping (String, Int) -> Void) {
        self.onShowApp = onShowApp
        self.onToggleWidget = onToggleWidget
        self.onToggle = onToggle
        self.onSkip = onSkip
        self.isWidgetOpen = isWidgetOpen
        self.onAddTask = onAddTask
        self.onToggleTask = onToggleTask
        self.onSetMinutes = onSetMinutes
        super.init()

        menu.delegate = self
        phaseItem.isEnabled = false
        widgetItem.target = self
        widgetItem.action = #selector(toggleWidget)
        toggleItem.target = self
        toggleItem.action = #selector(toggle)
        rebuildMenu()
        item.menu = menu
        item.button?.font = NSFont.monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: .medium)
        item.button?.toolTip = "Old Possum’s Book of Productivity"
        refresh()

        // Tick once a second so the countdown moves on its own between messages.
        ticker = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.refresh() }
        RunLoop.main.add(ticker!, forMode: .common)
    }

    /// The menu, made fresh each time it opens: the time, this session's tasks
    /// (tick one to mark it done), adding a task, the timer and its lengths.
    private func rebuildMenu() {
        menu.removeAllItems()
        menu.addItem(phaseItem)
        menu.addItem(.separator())

        menu.addItem(heading("This session"))
        let tasks = state.session
        if tasks.isEmpty {
            let none = NSMenuItem(title: "Nothing picked yet", action: nil, keyEquivalent: "")
            none.isEnabled = false
            menu.addItem(none)
        }
        for t in tasks {
            let now = t.id == state.taskId
            let row = NSMenuItem(title: (now ? "☞ " : "") + t.title, action: #selector(toggleTask(_:)), keyEquivalent: "")
            row.target = self
            row.representedObject = t.id
            row.state = t.done ? .on : .off
            row.toolTip = t.done ? "Done. Choose it to tick it back on." : "Choose it to mark it done."
            menu.addItem(row)
        }
        menu.addItem(button("Add a task…", #selector(addTask)))
        menu.addItem(.separator())

        menu.addItem(toggleItem)
        // Deep focus and meetings have no end of their own: "Rest now" / "End meeting".
        if !state.countsUp {
            menu.addItem(button("Skip to the next phase", #selector(skip)))
        } else if !(state.raw["fresh"] as? Bool ?? true) {
            menu.addItem(button(state.raw["skipLabel"] as? String ?? "End", #selector(skip)))
        }
        for length in Self.lengths {
            let current = state.minutes(length.key)
            let parent = NSMenuItem(title: "\(length.name): \(current) min", action: nil, keyEquivalent: "")
            let sub = NSMenu()
            for m in (length.options + [current]).reduce(into: [Int](), { if !$0.contains($1) { $0.append($1) } }).sorted() {
                let choice = NSMenuItem(title: "\(m) minutes", action: #selector(setMinutes(_:)), keyEquivalent: "")
                choice.target = self
                choice.representedObject = [length.key, m] as [Any]
                choice.state = m == current ? .on : .off
                sub.addItem(choice)
            }
            parent.submenu = sub
            menu.addItem(parent)
        }
        menu.addItem(.separator())

        menu.addItem(button("Show Old Possum", #selector(showApp)))
        menu.addItem(widgetItem)
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Quit Old Possum", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
    }

    private func heading(_ title: String) -> NSMenuItem {
        if #available(macOS 14.0, *) { return NSMenuItem.sectionHeader(title: title) }
        let h = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        h.isEnabled = false
        return h
    }

    private func button(_ title: String, _ action: Selector) -> NSMenuItem {
        let menuItem = NSMenuItem(title: title, action: action, keyEquivalent: "")
        menuItem.target = self
        return menuItem
    }

    var title: String { item.button?.title ?? "" }
    /// For the self-test: the menu as it would open, one line per item.
    var outline: [String] {
        rebuildMenu()
        return menu.items.map { $0.isSeparatorItem ? "—" : ($0.state == .on ? "✓ " : "") + $0.title }
    }
    /// For the self-test: which possum is showing ("awake", "asleep", or "none").
    var face: String { item.button?.image == nil ? "none" : item.button?.image === asleep ? "asleep" : "awake" }

    func update(_ next: TimerState) {
        state = next
        refresh()
    }

    private func refresh() {
        if let button = item.button {
            let image = state.paused ? asleep : awake
            button.image = image
            button.imagePosition = .imageLeft
            let words = state.menuTitle
            // Without the drawings (shouldn't happen) fall back to words alone.
            button.title = image == nil ? (words.isEmpty ? "Old Possum" : words) : (words.isEmpty ? "" : " \(words)")
            button.setAccessibilityLabel(state.spoken)
        }
        phaseItem.title = state.running ? "\(state.phaseLabel), \(state.clockLine)" : "\(state.phaseLabel), \(state.clock)"
        toggleItem.title = state.toggleLabel
    }

    func menuWillOpen(_ menu: NSMenu) {
        rebuildMenu()
        refresh()
        widgetItem.title = isWidgetOpen() ? "Hide the scene window" : "Show the scene window"
    }

    /// A small box to type a new task into; it goes to the end of this session.
    @objc private func addTask() {
        let alert = NSAlert()
        alert.messageText = "Add a task to this session"
        alert.informativeText = "It goes at the end of the list. Drag it higher in the app if it comes first."
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        field.placeholderString = "What will you do?"
        alert.accessoryView = field
        alert.addButton(withTitle: "Add")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let title = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if !title.isEmpty { onAddTask(String(title.prefix(120))) }
    }

    @objc private func toggleTask(_ sender: NSMenuItem) {
        if let id = sender.representedObject as? String { onToggleTask(id) }
    }

    @objc private func setMinutes(_ sender: NSMenuItem) {
        guard let pair = sender.representedObject as? [Any], let key = pair.first as? String, let m = pair.last as? Int else { return }
        onSetMinutes(key, m)
    }

    @objc private func showApp() { onShowApp() }
    @objc private func toggleWidget() { onToggleWidget() }
    @objc private func toggle() { onToggle() }
    @objc private func skip() { onSkip() }
}
