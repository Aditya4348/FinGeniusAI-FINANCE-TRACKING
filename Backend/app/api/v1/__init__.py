from fastapi import APIRouter
from app.api.v1.auth.router import router as auth_router
from app.api.v1.wallets.router import router as wallets_router
from app.api.v1.categories.router import router as categories_router
from app.api.v1.transactions.router import router as transactions_router
from app.api.v1.budget.router import router as budget_router
from app.api.v1.ai.router import router as ai_router

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth_router)
api_v1_router.include_router(wallets_router)
api_v1_router.include_router(categories_router)
api_v1_router.include_router(transactions_router)
api_v1_router.include_router(budget_router)
api_v1_router.include_router(ai_router)

__all__ = ["api_v1_router"]
