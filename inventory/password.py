"""Change only the local inventory role, retaining a recovery file until verified."""
import getpass
import os
import sys
from pathlib import Path

if os.name == 'nt':
    dll = os.add_dll_directory(os.environ['PG_BIN'])
import psycopg


def rotate(folder, port, prompt=getpass.getpass):
    current = folder / 'db-password'
    pending = folder / 'db-password.pending'
    old = current.read_text(encoding='utf8').strip()

    def connect(password):
        conn = psycopg.connect(host='127.0.0.1', port=port, dbname='dosi_inventory',
                               user='dosi_master', password=password, autocommit=True,
                               connect_timeout=4)
        actual = conn.execute('SHOW data_directory').fetchone()[0]
        if not (folder / 'pg').samefile(actual) or not conn.pgconn.used_password:
            conn.close()
            raise SystemExit('Unexpected database or authentication method. No change made.')
        return conn

    if pending.exists():
        # Interrupted after staging. Recover whichever credential PostgreSQL accepts.
        try:
            with connect(old):
                pending.unlink()
        except psycopg.OperationalError:
            with connect(pending.read_text(encoding='utf8')):
                pending.replace(current)
            print('Recovered the previous change. Use the password you chose last time.')
            return

    with connect(old) as conn:
        print('Set a new password for dosi_master on the inventory server only.')
        print('Use 12 or more characters. Typing is hidden. Leave blank to cancel.')
        while True:
            new = prompt('New password: ')
            if not new:
                print('Cancelled. No changes made.')
                return
            if len(new) < 12 or new.strip() != new or not new.isprintable() or new == old:
                print('Choose a different password of at least 12 characters without outer spaces.')
                continue
            if new == prompt('Confirm password: '):
                break
            print('Passwords did not match. Try again.')
        with pending.open('x', encoding='utf8') as f:
            f.write(new)
            f.flush()
            os.fsync(f.fileno())
        conn.pgconn.change_password(b'dosi_master', new.encode('utf8'))
        with connect(new):
            pending.replace(current)
    print('Password changed and verified. Restart Start-Inventory.cmd and update pgAdmin.')


if __name__ == '__main__':
    try:
        # pgAdmin's embedded Python omits the script directory from sys.path.
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from local_role import ensure_master
        folder = Path(__file__).resolve().parents[1] / '.inventory-data'
        if not (folder / 'db-password.pending').exists():
            ensure_master(folder)
        rotate(folder, 55432)
    except (OSError, psycopg.Error, KeyboardInterrupt, EOFError):
        raise SystemExit('Change incomplete. Run this utility again for recovery. Keep all password files.')
