from typing import Annotated, Any, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AuthInput(StrictModel):
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: str = Field(min_length=10, max_length=128)
    handle: str = Field(default="", max_length=30)
    display_name: str = Field(default="", max_length=80)


class ProfileInput(StrictModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    bio: str | None = Field(default=None, max_length=600)
    handle: str | None = Field(default=None, pattern=r"^[a-z0-9_.]{3,30}$")
    preferences: dict[str, bool] | None = None


class DraftInput(StrictModel):
    document: dict[str, Any]
    baseRevision: int = Field(ge=1)
    clientMutationId: str = Field(min_length=1, max_length=100)


class PublishInput(StrictModel):
    expectedRevision: int = Field(ge=1)
    note: str = Field(default="", max_length=300)


class RestoreInput(StrictModel):
    versionId: str
    expectedRevision: int


class VariantInput(StrictModel):
    sku: str = Field(min_length=1, max_length=80)
    options: dict[str, str] = Field(default_factory=dict)
    price_minor: int = Field(ge=0, le=100000000)
    stock: int = Field(ge=0, le=1000000)


HEX = r"^#[0-9a-fA-F]{6}$"
BACKDROP_KINDS = Literal["color", "gradient", "stripes", "dots", "sunburst", "arch", "ribbon", "photo"]


class Backdrop(StrictModel):
    """A seller-chosen scene behind the product. Only data, never markup."""

    kind: BACKDROP_KINDS = "color"
    a: str = Field(default="#CDB8FF", pattern=HEX)
    b: str = Field(default="#FFFBF3", pattern=HEX)
    text: str = Field(default="", max_length=40)
    asset_id: str | None = Field(default=None, max_length=120)


class Stage(StrictModel):
    """How a product is presented: its cut-out, the backdrop and how the two sit together."""

    v: Literal[1] = 1
    cutout: str | None = Field(default=None, max_length=120)
    backdrop: Backdrop = Field(default_factory=Backdrop)
    scale: float = Field(default=0.78, ge=0.35, le=1.2)
    x: float = Field(default=0.0, ge=-0.4, le=0.4)
    y: float = Field(default=0.03, ge=-0.4, le=0.4)
    outline: bool = False
    shadow: bool = True


KIND = r"^[a-z][a-z0-9-]{0,31}$"
Hex = Annotated[str, StringConstraints(pattern=HEX)]
Centimetres = Annotated[float, Field(ge=0.2, le=600)]


class VariantModel(StrictModel):
    """What one option changes about a product's size or colour."""

    w: Centimetres | None = None
    h: Centimetres | None = None
    d: Centimetres | None = None
    color: Hex | None = None
    color2: Hex | None = None


class ProductModel(StrictModel):
    """A product's shape and real size, so it can stand in someone's room at true scale."""

    v: Literal[1] = 1
    kind: str = Field(pattern=KIND)
    w: Centimetres
    h: Centimetres
    d: Centimetres
    color: Hex = "#D8B98E"
    color2: Hex = "#FFFBF3"
    variants: dict[Annotated[str, StringConstraints(max_length=80)], VariantModel] = Field(
        default_factory=dict, max_length=100
    )


class CutoutInput(StrictModel):
    asset_id: str = Field(pattern=r"^[a-f0-9-]{36}$")


class ProductInput(StrictModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=6000)
    price_minor: int = Field(ge=0, le=100000000)
    image: str = Field(default="seed_product_0", max_length=120)
    category: Literal["Fashion", "Home & living", "Art & prints", "Jewelry", "Beauty", "Lifestyle"] = "Lifestyle"
    status: Literal["draft", "published", "archived"] = "draft"
    variants: list[VariantInput] = Field(min_length=1, max_length=100)
    stage: Stage | None = None
    model: ProductModel | None = None

    @field_validator("variants")
    @classmethod
    def unique_skus(cls, value: list[VariantInput]) -> list[VariantInput]:
        if len({v.sku for v in value}) != len(value):
            raise ValueError("Variant SKUs must be unique")
        return value


class QuantityInput(StrictModel):
    quantity: int = Field(ge=0, le=99)


class CheckoutItem(StrictModel):
    variant_id: str
    quantity: int = Field(ge=1, le=99)


class QuoteInput(StrictModel):
    items: list[CheckoutItem] = Field(min_length=1, max_length=50)


class Address(StrictModel):
    name: str = Field(min_length=2, max_length=120)
    line1: str = Field(min_length=3, max_length=200)
    city: str = Field(min_length=2, max_length=100)
    postcode: str = Field(pattern=r"^\d{5}$")
    country: Literal["MY"] = "MY"


class CheckoutInput(QuoteInput):
    address: Address


class ShipInput(StrictModel):
    tracking: str = Field(min_length=3, max_length=160)


class ReportInput(StrictModel):
    target_id: str = Field(max_length=120)
    target_type: Literal["shop", "product", "profile"]
    reason: str = Field(min_length=10, max_length=1000)


class SellerInput(StrictModel):
    accepted_terms: Literal[True]


class CollectionInput(StrictModel):
    title: str = Field(min_length=1, max_length=160)
    product_ids: list[str] = Field(max_length=100)

    @field_validator("product_ids")
    @classmethod
    def unique_products(cls, value: list[str]) -> list[str]:
        if len(value) != len(set(value)):
            raise ValueError("A product may appear only once in a collection")
        return value


class RefreshInput(StrictModel):
    refresh_token: str = Field(min_length=1, max_length=8000)


class ShopInput(StrictModel):
    name: str = Field(min_length=1, max_length=100)
    bio: str = Field(max_length=600)
    location: str = Field(max_length=100)
    shipping_minor: int = Field(ge=0, le=100000)
    return_policy: str = Field(min_length=10, max_length=1000)


WALLS = Literal["n", "e", "s", "w"]
Metres = Annotated[float, Field(ge=-6, le=6, allow_inf_nan=False)]
Size = Annotated[float, Field(gt=0, le=6, allow_inf_nan=False)]


class RoomProduct(StrictModel):
    slug: str = Field(min_length=1, max_length=180)
    sku: str | None = Field(default=None, max_length=80)


class RoomItem(StrictModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    kind: str = Field(pattern=KIND)
    mount: Literal["floor", "rug", "surface", "wall", "ceiling"]
    x: Metres
    y: Metres
    z: Metres
    rot: float = Field(ge=-1000, le=1000, allow_inf_nan=False)
    wall: WALLS | None = None
    parent: str | None = Field(default=None, max_length=40)
    size: tuple[Size, Size, Size]
    colors: list[Hex] = Field(max_length=8)
    product: RoomProduct | None = None
    on: bool | None = None


class RoomOpening(StrictModel):
    wall: WALLS
    u: Metres
    sill: float = Field(ge=0, le=4)
    w: float = Field(gt=0, le=10)
    h: float = Field(gt=0, le=4)
    arch: bool = False
    curtain: Hex | None = None


class RoomStyle(StrictModel):
    wall: Hex
    wall2: Hex
    wallKind: Literal["plaster", "brick", "panel"]
    floor: Hex
    floorKind: Literal["planks", "tile", "carpet", "plain"]
    trim: Hex
    frame: Hex


class RoomDocument(StrictModel):
    """Someone's room: plain measurements in metres, never markup or links."""

    v: Literal[1] = 1
    name: str = Field(min_length=1, max_length=60)
    template: str = Field(pattern=KIND)
    shape: Literal["square", "rectangle"]
    w: float = Field(ge=2, le=10)
    d: float = Field(ge=2, le=10)
    h: float = Field(ge=2.2, le=4)
    mood: Literal["morning", "day", "golden", "dusk", "night", "neon"]
    style: RoomStyle
    openings: list[RoomOpening] = Field(max_length=6)
    items: list[RoomItem] = Field(max_length=90)

    @model_validator(mode="after")
    def consistent(self) -> "RoomDocument":
        if self.shape == "square" and abs(self.w - self.d) > 0.005:
            raise ValueError("A square room has equal sides")
        by_id = {i.id: i for i in self.items}
        if len(by_id) != len(self.items):
            raise ValueError("Item ids must be unique")
        for item in self.items:
            if item.mount == "wall" and item.wall is None:
                raise ValueError("A wall piece needs a wall")
            seen = {item.id}
            above = item.parent
            while above is not None:
                if above not in by_id or above in seen:
                    raise ValueError("A piece must stand on another piece in the room")
                seen.add(above)
                above = by_id[above].parent
        return self


class RoomInput(StrictModel):
    document: RoomDocument
    baseRevision: int = Field(default=0, ge=0)
