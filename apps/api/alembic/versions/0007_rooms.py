"""Everyone's own 3D room, and the real size and shape of each product so it can stand in one."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.seed import model_samples

    op.execute("ALTER TABLE products ADD COLUMN IF NOT EXISTS model JSONB")
    op.create_table(
        "rooms",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("profiles.id"), primary_key=True),
        sa.Column("document", postgresql.JSONB(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute('ALTER TABLE "rooms" ENABLE ROW LEVEL SECURITY')
    op.execute('REVOKE ALL ON "rooms" FROM PUBLIC')
    for role in ["anon", "authenticated"]:
        op.execute(
            f"DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='{role}') THEN REVOKE ALL ON \"rooms\" FROM {role}; END IF; END $$"
        )
    model_samples(Session(bind=op.get_bind()))


def downgrade() -> None:
    op.drop_table("rooms")
    op.drop_column("products", "model")
