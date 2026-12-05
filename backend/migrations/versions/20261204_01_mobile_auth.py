"""Alembic revision: migrate users table to mobile-number authentication while preserving legacy accounts."""

from alembic import op
import sqlalchemy as sa

revision = "20261204_01_mobile_auth"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.alter_column("users", "email", existing_type=sa.String(length=320), nullable=True)
        op.add_column("users", sa.Column("mobile_number", sa.String(length=32), nullable=True))
        op.add_column("users", sa.Column("country_code", sa.String(length=10), nullable=True))
        op.create_index("ix_users_mobile_number", "users", ["mobile_number"], unique=True)
    else:
        with op.batch_alter_table("users") as batch:
            batch.alter_column("email", existing_type=sa.String(length=320), nullable=True)
            batch.add_column(sa.Column("mobile_number", sa.String(length=32), nullable=True))
            batch.add_column(sa.Column("country_code", sa.String(length=10), nullable=True))
            batch.create_index("ix_users_mobile_number", ["mobile_number"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_users_mobile_number", table_name="users")
    op.drop_column("users", "country_code")
    op.drop_column("users", "mobile_number")
