"""Verify preview isolation without opening a GUI or connecting accounts."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from app import App


class DemoIsolationTests(unittest.TestCase):
    def setUp(self):
        self.app = App.__new__(App)
        self.app.demo = True
        self.messages = []
        self.app.status = SimpleNamespace(set=self.messages.append)

    def test_demo_cannot_start_worker_or_run(self):
        with self.assertRaises(RuntimeError):
            self.app.worker()
        with patch('app.subprocess.Popen', side_effect=AssertionError('No process allowed')):
            self.app.request('run', {'profiles': ['example']})
            self.app.request('open')
            self.app.run()
        self.assertTrue(all('DEMO DATA' in text for text in self.messages))

    def test_demo_does_not_write_or_open_profiles(self):
        with patch('app.Path.mkdir', side_effect=AssertionError('No writes allowed')):
            self.assertTrue(self.app.save_profiles())
        with patch('webbrowser.open', side_effect=AssertionError('No browser allowed')):
            self.app.open_selected(None)

    def test_demo_does_not_import_private_files(self):
        with patch('app.filedialog.askopenfilename', side_effect=AssertionError('No picker allowed')):
            self.app.import_file()
            self.app.configure_youtube()
        with patch('app.filedialog.askopenfilenames', side_effect=AssertionError('No picker allowed')):
            self.app.import_metrics()


if __name__ == '__main__':
    unittest.main()
