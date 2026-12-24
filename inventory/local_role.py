"""One-time migration of the isolated local PostgreSQL bootstrap role."""
import secrets
import psycopg
from psycopg import sql


def ensure_master(folder, port=55432):
    password = (folder / 'db-password').read_text(encoding='utf8').strip()

    def connect(user, pwd=password):
        c = psycopg.connect(host='127.0.0.1', port=port, dbname='postgres',
                            user=user, password=pwd, connect_timeout=4, autocommit=True)
        if not (folder / 'pg').samefile(c.execute('SHOW data_directory').fetchone()[0]):
            c.close()
            raise RuntimeError('Unexpected inventory cluster')
        return c

    try:
        current = connect('dosi_master')
    except psycopg.OperationalError:
        current = connect('dosi_local')
    with current as c:
        if c.execute('SELECT current_user').fetchone()[0] == 'dosi_master':
            return
        if c.execute("SELECT 1 FROM pg_roles WHERE rolname='dosi_master'").fetchone():
            raise RuntimeError('dosi_master already exists. No roles changed.')
        # A session cannot rename its own login. Use a short-lived second
        # connection and retain the original role OID, ownership and password.
        name = 'dosi_migrate_' + secrets.token_hex(12)
        helper = sql.Identifier(name)
        key = secrets.token_hex(32)
        verifier = c.pgconn.encrypt_password(key.encode(), name.encode(), b'scram-sha-256')
        c.execute(sql.SQL("CREATE ROLE {} LOGIN SUPERUSER PASSWORD {} VALID UNTIL {}").format(
            helper, sql.Literal(verifier.decode()),
            sql.Literal(c.execute("SELECT (now()+interval '1 minute')::text").fetchone()[0])))
        try:
            with connect(name, key) as other:
                with other.transaction():
                    other.execute('ALTER ROLE dosi_local RENAME TO dosi_master')
                    other.pgconn.change_password(b'dosi_master', password.encode())
            with connect('dosi_master'):
                print('Verified PostgreSQL login dosi_master.')
        finally:
            c.execute(sql.SQL('DROP ROLE {}').format(helper))
