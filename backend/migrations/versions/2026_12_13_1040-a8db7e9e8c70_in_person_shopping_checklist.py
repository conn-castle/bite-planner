"""in person shopping checklist

Revision ID: a8db7e9e8c70
Revises: f27a1b9c40de
Create Date: 2026-12-13 10:40:56.412976

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a8db7e9e8c70"
down_revision: str | Sequence[str] | None = "f27a1b9c40de"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "grocery_order",
        sa.Column("in_person", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column(
        "shopping_list_item",
        sa.Column("checked", sa.Boolean(), server_default="false", nullable=False),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("shopping_list_item", "checked")
    op.drop_column("grocery_order", "in_person")
