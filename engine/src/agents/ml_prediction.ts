/**
 * ml_prediction agent — calls the external ML service for breast cancer prediction.
 *
 * Config:
 *   ml_url      — base URL of the ML service (default: ML_SERVICE_URL env var or http://ml_service:8001)
 *   features    — array of 30 numbers (optional; falls back to input.features or
 *                 extracting 30 numeric values from the input)
 */

export interface MlPredictionConfig {
    ml_url?: string;
    features?: number[];
}

export interface MlPredictionOutput {
    prediction: string;
    label: string;
    probability: number;
    probabilities: Record<string, number>;
    features_used: number;
}

export async function runMlPredictionAgent(
    config: MlPredictionConfig,
    input: Record<string, unknown>
): Promise<MlPredictionOutput> {
    const mlUrl = config.ml_url
        || process.env.ML_SERVICE_URL
        || 'http://ml_service:8001';

    // Resolve features: config → input.features → numeric values in input
    let features: number[] | null = null;

    if (Array.isArray(config.features) && config.features.length === 30) {
        features = config.features as number[];
    } else if (Array.isArray(input.features) && (input.features as unknown[]).length === 30) {
        features = (input.features as unknown[]).map(Number);
    } else {
        // Last resort: collect all numeric values from the input object
        const nums = Object.values(input)
            .filter(v => typeof v === 'number' || (typeof v === 'string' && !isNaN(Number(v))))
            .map(Number)
            .slice(0, 30);
        if (nums.length === 30) features = nums;
    }

    if (!features || features.length !== 30) {
        throw new Error(
            `ml_prediction : 30 caractéristiques numériques requises, reçu ${features?.length ?? 0}. ` +
            'Configurez le champ "features" dans le nœud ou transmettez-les dans les données.'
        );
    }

    const response = await fetch(`${mlUrl}/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ features }),
        signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`ML service HTTP ${response.status}: ${text.slice(0, 200)}`);
    }

    const result = await response.json() as {
        prediction: string;
        label: string;
        probability: number;
        probabilities: Record<string, number>;
    };

    return {
        prediction: result.prediction,
        label: result.label,
        probability: result.probability,
        probabilities: result.probabilities,
        features_used: features.length,
    };
}
