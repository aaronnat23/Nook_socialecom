"""Close direct access to uploaded image bytes, as 0003 did for the tables that existed then."""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute('ALTER TABLE "asset_blobs" ENABLE ROW LEVEL SECURITY')
    op.execute('REVOKE ALL ON "asset_blobs" FROM PUBLIC')
    for role in ["anon", "authenticated"]:
        op.execute(
            f"DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='{role}') THEN REVOKE ALL ON \"asset_blobs\" FROM {role}; END IF; END $$"
        )


def downgrade() -> None:
    # Like 0003, access that was revoked is not handed back.
    op.execute('ALTER TABLE "asset_blobs" DISABLE ROW LEVEL SECURITY')
