"""Pydantic v2 schemas for AgroTwin Hybrid AI Plant Disease & Disorder Identification."""

from typing import Any, Literal
from pydantic import BaseModel, Field


PlantPartLiteral = Literal[
    "leaf",
    "leaf_closeup",
    "leaf_back",
    "full_plant",
    "stem",
    "root",
    "panicle_or_ear",
    "unknown",
]

QualitativeUncertaintyLiteral = Literal[
    "likely_condition",
    "multiple_possible_conditions",
    "insufficient_visual_evidence",
    "unsupported_crop",
    "unknown_condition",
    "additional_photographs_required",
]

DiseaseCategoryLiteral = Literal[
    "healthy",
    "infectious_fungal",
    "infectious_bacterial",
    "infectious_viral",
    "infectious_viral_oomycete",
    "infectious_fungal_bacterial",
    "nutrient_deficiency",
    "environmental_stress",
    "pest_or_physical_damage",
    "unsupported_or_non_plant",
    "unknown",
]


class ScientificReferenceDTO(BaseModel):
    name: str
    url: str
    retrieved_at: str


class AlternativeConditionDTO(BaseModel):
    name: str
    scientific_name: str | None = None
    category: str
    rationale: str


class ImageQualityReportDTO(BaseModel):
    image_index: int
    filename: str
    plant_part_hint: str
    width: int
    height: int
    sharpness_score: float
    mean_brightness: float
    is_blurry: bool
    is_low_detail_or_blank: bool
    warnings: list[str] = Field(default_factory=list)


class VisionAIAnalysisResult(BaseModel):
    """Strict structured JSON schema expected from Multimodal Vision AI providers."""

    is_plant_visible: bool
    recognized_crop: str  # "rice" | "wheat" | "maize" | "unsupported" | "uncertain"
    unsupported_crop_name: str | None = None
    plant_part_detected: str = "leaf"
    plant_condition: Literal[
        "healthy", "diseased", "nutrient_deficiency", "environmental_stress", "pest_damage", "uncertain", "non_plant"
    ]
    suspected_disease: str
    scientific_pathogen: str | None = None
    disease_category: str = "unknown"
    visible_symptoms: list[str] = Field(default_factory=list)
    visual_evidence_explanation: str = ""
    alternative_possible_conditions: list[AlternativeConditionDTO] = Field(default_factory=list)
    possible_causes: list[str] = Field(default_factory=list)
    qualitative_uncertainty: QualitativeUncertaintyLiteral = "multiple_possible_conditions"
    additional_photographs_required: list[str] = Field(default_factory=list)
    limitations: str = ""


class DiseaseAnalysisResponseDTO(BaseModel):
    """Validated comprehensive API response consumed by AgroTwin Disease Detection UI."""

    scan_id: str | None = None
    crop_name: str
    recognized_crop: str
    manual_crop_selected: str | None = None
    crop_mismatch_requires_confirmation: bool = False
    plant_part: str
    plant_condition: str
    suspected_disease: str
    scientific_pathogen: str | None = None
    disease_category: str
    visible_symptoms: list[str]
    visual_evidence_explanation: str
    alternative_possible_diseases: list[AlternativeConditionDTO]
    possible_causes: list[str]
    environmental_risk_factors: list[str]
    confidence_score: float | None = None  # Only populated from calibrated local CNN or provider probability
    qualitative_uncertainty: QualitativeUncertaintyLiteral
    severity_estimate: str = "Severity not available"
    immediate_management_guidance: list[str]
    long_term_prevention: list[str]
    cultural_management_practices: list[str]
    ipm_guidance: list[str]
    additional_photographs_required: list[str]
    recommended_next_steps: list[str]
    scientific_references: list[ScientificReferenceDTO]
    analysis_engine: str
    analysis_mode: str
    model_version: str
    analyzed_at: str
    uncertainty_status: bool
    engine_disagreement: str | None = None
    limitations: str
    language: str = "en"
    machine_translated_notice: str | None = None
    image_quality_reports: list[ImageQualityReportDTO] = Field(default_factory=list)
    gradcam_url: str | None = None
    # Compatibility fields preserved for existing frontend DiseaseDetectionResponse
    crop: str
    predictedClass: str
    isHealthy: bool
    confidence: float
    gradCamHeatmapUrl: str | None = None
    symptoms: list[str]
    managementGuidance: list[str]
    modelArchitecture: str
    analyzedAt: str
    source: str
    top_probabilities: list[dict[str, Any]] = Field(default_factory=list)
