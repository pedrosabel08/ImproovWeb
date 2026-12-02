"""Private snapshot storage validation; never contacts a production share."""
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from deadline_snapshots import private_root


class SnapshotRootTests(unittest.TestCase):
    def test_missing_root_has_no_default(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(RuntimeError, 'ausente'):
                private_root()

    def test_rejects_local_mapped_device_and_incomplete_paths(self):
        paths = [r'C:\snapshots', r'Z:\snapshots', r'\\server',
                 '\\\\server\\', r'\\?\UNC\server\share',
                 r'\\.\server\share', r'\\server\share\..\escape',
                 r'\\server\share\.\escape', r'\\server\\share',
                 r'\\server\share\bad.', r'\\server\share/bad',
                 r'\\server\share\bad:stream']
        for value in paths:
            with self.subTest(value=value), patch.dict(os.environ, {'DEADLINE_SNAPSHOT_ROOT': value}):
                with self.assertRaisesRegex(RuntimeError, 'inválido'):
                    private_root()

    def test_accepts_only_preexisting_directory_without_creating_it(self):
        value = r'\\approved-server\private-share\snapshots'
        with patch.dict(os.environ, {'DEADLINE_SNAPSHOT_ROOT': value}), \
                patch('deadline_snapshots.Path.is_dir', return_value=True), \
                patch('deadline_snapshots.Path.mkdir') as mkdir:
            self.assertEqual(private_root(), Path(value))
            mkdir.assert_not_called()

    def test_missing_or_denied_directory_is_explicit(self):
        value = r'\\approved-server\private-share\snapshots'
        with patch.dict(os.environ, {'DEADLINE_SNAPSHOT_ROOT': value}):
            with patch('deadline_snapshots.Path.is_dir', return_value=False):
                with self.assertRaisesRegex(RuntimeError, 'provisionado'):
                    private_root()
            with patch('deadline_snapshots.Path.is_dir', side_effect=PermissionError()):
                with self.assertRaisesRegex(RuntimeError, 'conta do worker'):
                    private_root()

    def test_resolved_public_tree_is_rejected_even_for_unc_alias(self):
        public = os.path.normcase(os.path.abspath('public-tree'))
        with patch.dict(os.environ, {'DEADLINE_SNAPSHOT_ROOT': r'\\server\web-alias\snapshots'}), \
                patch('deadline_snapshots.os.path.realpath', side_effect=[public, public + os.sep + 'snapshots']):
            with self.assertRaisesRegex(RuntimeError, 'árvore pública'):
                private_root()


if __name__ == '__main__':
    unittest.main()
