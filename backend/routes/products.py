# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List
from database import get_db
from models.schemas import ProductModel, ProductCreate, ProductResponse, ProductUpdate, LowStockResponse

router = APIRouter(prefix="/products", tags=["Products"])

@router.get("/", response_model=List[ProductResponse])
def get_products(db: Session = Depends(get_db)):
    return db.query(ProductModel).all()

@router.get("/low-stock", response_model=LowStockResponse)
def get_low_stock_products(db: Session = Depends(get_db)):
    all_products = db.query(ProductModel).all()
    low_items = []
    for p in all_products:
        stock = p.current_stock if p.current_stock is not None else 0
        reorder = p.reorder_level if p.reorder_level is not None else 10
        if stock <= reorder:
            ratio = (stock / reorder) if reorder > 0 else 0.0
            low_items.append((
                ratio,
                stock,
                {
                    "product_id": p.product_id,
                    "product_name": p.product_name,
                    "current_stock": stock,
                    "reorder_level": reorder,
                },
            ))
    low_items.sort(key=lambda x: (x[0], x[1], x[2]["product_id"]))
    items = [entry[2] for entry in low_items]
    return {"count": len(items), "items": items}

@router.post("/", response_model=ProductResponse)
def create_product(product: ProductCreate, db: Session = Depends(get_db)):
    db_product = ProductModel(**product.dict())
    db.add(db_product)
    db.commit()
    db.refresh(db_product)
    return db_product

@router.get("/{product_id}", response_model=ProductResponse)
def get_product(product_id: str, db: Session = Depends(get_db)):
    product = db.query(ProductModel).filter(ProductModel.product_id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return product

@router.patch("/{product_id}", response_model=ProductResponse)
def update_product(product_id: str, product_update: ProductUpdate, db: Session = Depends(get_db)):
    product = db.query(ProductModel).filter(ProductModel.product_id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    update_data = product_update.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(product, field, value)

    db.commit()
    db.refresh(product)
    return product

@router.delete("/{product_id}")
def delete_product(product_id: str, db: Session = Depends(get_db)):
    product = db.query(ProductModel).filter(ProductModel.product_id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    db.delete(product)
    db.commit()
    return {"detail": f"Product {product_id} deleted"}