import os
import unittest
import uuid

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests")

from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models import AIMappingRule, Category, User
from app.schemas.ai import AIMappingRuleUpdate
from app.service.ai_service import AIService


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


class AIMappingRuleServiceTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        Base.metadata.drop_all(bind=self.engine)
        Base.metadata.create_all(bind=self.engine)
        self.db = self.TestingSessionLocal()

        self.user = User(
            id=uuid.uuid4(),
            email="mapping@example.com",
            hashed_password="hashed-password",
            name="Mapping User",
            username="mapping-user",
        )
        self.other_user = User(
            id=uuid.uuid4(),
            email="other@example.com",
            hashed_password="hashed-password",
            name="Other User",
            username="other-user",
        )
        self.expense_category = Category(
            id=uuid.uuid4(),
            user_id=self.user.id,
            name="Food",
            type="expense",
        )
        self.income_category = Category(
            id=uuid.uuid4(),
            user_id=self.user.id,
            name="Salary",
            type="income",
        )
        self.rule = AIMappingRule(
            id=uuid.uuid4(),
            user_id=self.user.id,
            category_id=self.expense_category.id,
            keyword="coffee",
            type="expense",
        )
        self.other_rule = AIMappingRule(
            id=uuid.uuid4(),
            user_id=self.other_user.id,
            category_id=self.expense_category.id,
            keyword="other",
            type="expense",
        )
        self.db.add_all(
            [
                self.user,
                self.other_user,
                self.expense_category,
                self.income_category,
                self.rule,
                self.other_rule,
            ]
        )
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_updates_keyword_without_changing_other_fields(self):
        updated = AIService.update_mapping_rule(
            self.db,
            self.user.id,
            self.rule.id,
            AIMappingRuleUpdate.model_validate({"keyword": "  espresso  "}),
        )

        self.assertEqual(updated.keyword, "espresso")
        self.assertEqual(updated.category_id, self.expense_category.id)
        self.assertEqual(updated.type, "expense")

    def test_updates_category_and_type_together(self):
        updated = AIService.update_mapping_rule(
            self.db,
            self.user.id,
            self.rule.id,
            AIMappingRuleUpdate.model_validate(
                {"category_id": self.income_category.id, "type": "income"}
            ),
        )

        self.assertEqual(updated.category_id, self.income_category.id)
        self.assertEqual(updated.type, "income")

    def test_rejects_rule_owned_by_another_user(self):
        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as error:
            AIService.update_mapping_rule(
                self.db,
                self.user.id,
                self.other_rule.id,
                AIMappingRuleUpdate.model_validate({"keyword": "changed"}),
            )

        self.assertEqual(error.exception.status_code, 404)

    def test_rejects_category_type_mismatch(self):
        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as error:
            AIService.update_mapping_rule(
                self.db,
                self.user.id,
                self.rule.id,
                AIMappingRuleUpdate.model_validate(
                    {"category_id": self.income_category.id}
                ),
            )

        self.assertEqual(error.exception.status_code, 400)
        self.db.refresh(self.rule)
        self.assertEqual(self.rule.category_id, self.expense_category.id)

    def test_deletes_owned_rule(self):
        AIService.delete_mapping_rule(self.db, self.user.id, self.rule.id)

        self.assertIsNone(
            self.db.query(AIMappingRule)
            .filter(AIMappingRule.id == self.rule.id)
            .first()
        )
        self.assertIsNotNone(
            self.db.query(Category)
            .filter(Category.id == self.expense_category.id)
            .first()
        )

    def test_rejects_deleting_another_users_rule(self):
        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as error:
            AIService.delete_mapping_rule(self.db, self.user.id, self.other_rule.id)

        self.assertEqual(error.exception.status_code, 404)
        self.assertIsNotNone(
            self.db.query(AIMappingRule)
            .filter(AIMappingRule.id == self.other_rule.id)
            .first()
        )


if __name__ == "__main__":
    unittest.main()
