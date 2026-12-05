"""Pydantic schemas for mobile-first authentication, user profile, preferences, and notifications."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


LandUnitLiteral = Literal["acres", "hectares", "sqm", "sqft", "bigha", "guntha"]


class AuthUserDTO(BaseModel):
    """User DTO compatible with preserved legacy accounts and mobile-first accounts."""

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: uuid.UUID
    name: str
    username: str
    mobileNumber: str | None = None
    countryCode: str | None = None
    email: EmailStr | None = None
    role: str
    preferredLanguage: str
    preferredLandUnit: str
    isVerified: bool = True
    emailVerified: bool = True


class RegisterRequest(BaseModel):
    username: str = Field(min_length=2, max_length=80)
    country_code: str = Field(default="+91", min_length=2, max_length=8)
    mobile_number: str = Field(min_length=5, max_length=24)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    preferred_language: str = Field(default="en", max_length=16)

    @model_validator(mode="after")
    def validate_passwords_match(self) -> "RegisterRequest":
        if self.password != self.confirm_password:
            raise ValueError("Password and confirm password do not match.")
        return self


class LoginRequest(BaseModel):
    country_code: str = Field(default="+91", min_length=2, max_length=8)
    mobile_number: str = Field(min_length=5, max_length=24)
    password: str = Field(min_length=8, max_length=128)
    remember_me: bool = True


class AuthSessionResponse(BaseModel):
    user: AuthUserDTO
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    verificationRequired: bool = False


class PasswordResetRequest(BaseModel):
    country_code: str = Field(default="+91", min_length=2, max_length=8)
    mobile_number: str = Field(min_length=5, max_length=24)


class PasswordResetConfirmRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str | None = Field(default=None, min_length=8, max_length=128)

    @model_validator(mode="after")
    def validate_confirm(self) -> "PasswordResetConfirmRequest":
        if self.confirm_password is not None and self.new_password != self.confirm_password:
            raise ValueError("New password and confirm password do not match.")
        return self


class UserProfileUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)


class UserPreferencesUpdateRequest(BaseModel):
    preferred_language: str | None = Field(default=None, max_length=16)
    preferred_land_unit: LandUnitLiteral | None = None


class NotificationDTO(BaseModel):
    id: uuid.UUID
    farm_id: uuid.UUID | None
    category: str
    severity: str
    title: str
    body: str
    is_read: bool
    created_at: datetime


class ContactInquiryRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    subject: str = Field(min_length=3, max_length=180)
    message: str = Field(min_length=10, max_length=4000)
    language: str = Field(default="en", max_length=16)


class OkResponse(BaseModel):
    ok: bool = True
    message: str | None = None
