import re
import unittest
from pathlib import Path


SOURCE = Path(__file__).with_name("src") / "ui.js"


class DialogFocusChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = SOURCE.read_text(encoding="utf-8")

    def test_dialog_cycles_tab_inside_and_restores_focus(self):
        self.assertIn('document.addEventListener("keydown", onKey)', self.source)
        self.assertIn('trapTab(event, dialogElement)', self.source)
        self.assertIn('restoreFocus(previousFocus)', self.source)
        self.assertRegex(self.source, r'if \(event\.shiftKey && document\.activeElement === first\)')
        self.assertRegex(self.source, r'if \(!event\.shiftKey && document\.activeElement === last\)')

    def test_sheet_has_the_same_keyboard_boundary(self):
        sheet = self.source[self.source.index("export function sheet"):]
        self.assertIn('tabindex: -1', sheet)
        self.assertIn('trapTab(event, sheetElement)', sheet)
        self.assertIn('focusInitial(sheetElement)', sheet)
        self.assertIn('restoreFocus(previousFocus)', sheet)

    def test_disabled_controls_are_not_focus_targets(self):
        self.assertIn('button:not([disabled])', self.source)
        self.assertIn('input:not([disabled])', self.source)
        self.assertIn('select:not([disabled])', self.source)
        self.assertIn('textarea:not([disabled])', self.source)


if __name__ == "__main__":
    unittest.main()
