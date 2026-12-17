import AppKit
import WebKit

/// The main window's web view. A web view takes every press for the page, so
/// the window could only be moved by the thin strip at the very top. The page
/// (js/window-drag.js) says, as the pointer moves, whether it's over somewhere
/// you'd expect to grab: the top bar or bare parchment, away from anything you
/// can click, type in or drag. A press there moves the window once the mouse
/// moves; a plain click still goes to the page.
final class MainWebView: WKWebView {
    /// Set by the page as the pointer moves ({ type: "grabArea", on }).
    var overGrabArea = false

    override func mouseDown(with event: NSEvent) {
        let modifiers = event.modifierFlags.intersection([.control, .command, .option, .shift])
        guard overGrabArea, modifiers.isEmpty, let window else { return super.mouseDown(with: event) }
        // Wait to see whether this is a drag or a click.
        let start = event.locationInWindow
        while let next = window.nextEvent(matching: [.leftMouseDragged, .leftMouseUp]) {
            if next.type == .leftMouseUp {
                super.mouseDown(with: event)
                super.mouseUp(with: next)
                return
            }
            let p = next.locationInWindow
            if hypot(p.x - start.x, p.y - start.y) >= 3 {
                window.performDrag(with: event)
                return
            }
        }
    }

    /// Like a title bar: an inactive window can be grabbed with the first press.
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        overGrabArea || super.acceptsFirstMouse(for: event)
    }
}
