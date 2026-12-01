export const AIR_TEST_NAMES = [
  'SIBO',
  'LACTOSA',
  'FRUCTUOSA',
  'SACAROSA',
  'SIBO C/LACTULON',
  'SIBO C/ LACTULON',
  'TEST DE AIRE',
  'AIRES',
] as const;

const GENERIC_AIR_TEST_NAMES = new Set(['TEST DE AIRE', 'AIRES']);

const CANONICAL_AIR_TEST_SET = new Set([
  'SIBO',
  'LACTOSA',
  'FRUCTUOSA',
  'SACAROSA',
  'SIBO C/LACTULON',
  'TEST DE AIRE',
  'AIRES',
]);

/**
 * Normalizes breath test names (uppercase, trimmed, unified SIBO C/LACTULON spacing).
 */
export function normalizeAirTestName(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim().toUpperCase();
  if (trimmed === 'SIBO C/ LACTULON') return 'SIBO C/LACTULON';
  return trimmed;
}

/**
 * Guards against PAB/curve tests being treated as breath tests.
 */
export function isPabAnalysisName(value?: string | null): boolean {
  if (!value) return false;
  const u = value.trim().toUpperCase();
  return (
    u === 'CURVA' ||
    u === 'CURVAS' ||
    u === 'PAB' ||
    u.includes('PAB') ||
    u.includes('CURVA') ||
    u.includes('ARGININA') ||
    u.includes('CLONIDINA')
  );
}

export function isAirTestName(value?: string | null): boolean {
  const norm = normalizeAirTestName(value);
  return norm !== '' && CANONICAL_AIR_TEST_SET.has(norm);
}

export interface AireAnalysisLike {
  name?: string | null;
  analysis_name?: string | null;
  subtype?: string | null;
  aire_test_subtype?: string | null;
}

export interface AireAppointmentLike {
  is_domicilio?: boolean | null;
  aire_test_type?: string | null;
  analysis_type?: string | null;
  analyses?: AireAnalysisLike[] | null;
}

/**
 * Returns true when an appointment belongs to the /calendario-aire view.
 */
export function isAireAppointment(apt?: AireAppointmentLike | null): boolean {
  if (!apt || apt.is_domicilio) return false;

  const aireType = (apt.aire_test_type || '').trim();
  if (aireType !== '' && !isPabAnalysisName(aireType)) {
    return true;
  }

  if (isAirTestName(apt.analysis_type)) {
    return true;
  }

  if (Array.isArray(apt.analyses)) {
    return apt.analyses.some((ana) => {
      const name = ana?.name ?? ana?.analysis_name;
      const subtype = ana?.subtype ?? ana?.aire_test_subtype;
      if (isAirTestName(name) || isAirTestName(subtype)) return true;
      if (subtype && subtype.trim() !== '' && !isPabAnalysisName(subtype)) return true;
      return false;
    });
  }

  return false;
}

/**
 * Resolves the display/counting breath test type from multiple sources on an appointment.
 */
export function resolveAireTestType(apt?: AireAppointmentLike | null): string | undefined {
  if (!apt) return undefined;
  const aireType = (apt.aire_test_type || '').trim();
  if (aireType && !isPabAnalysisName(aireType) && !GENERIC_AIR_TEST_NAMES.has(normalizeAirTestName(aireType))) {
    return aireType;
  }

  if (Array.isArray(apt.analyses) && apt.analyses.length > 0) {
    const airAnalysis = apt.analyses.find((a) => {
      const name = a?.name ?? a?.analysis_name;
      const subtype = a?.subtype ?? a?.aire_test_subtype;
      return (
        isAirTestName(subtype) ||
        isAirTestName(name) ||
        (subtype && subtype.trim() !== '' && !isPabAnalysisName(subtype))
      );
    });
    if (airAnalysis) {
      const sub = (airAnalysis.subtype ?? airAnalysis.aire_test_subtype ?? '').trim();
      const name = (airAnalysis.name ?? airAnalysis.analysis_name ?? '').trim();
      if (sub && !GENERIC_AIR_TEST_NAMES.has(normalizeAirTestName(sub))) return sub;
      if (name && !GENERIC_AIR_TEST_NAMES.has(normalizeAirTestName(name))) return name;
      return sub || name;
    }
  }

  return aireType || apt.analysis_type || undefined;
}

/**
 * Resolves the aire_test_type to persist on create/update/ingreso without accidentally wiping it.
 */
export function resolveAireTestTypeForSave({
  analysisNames,
  analysisSubtypes = [],
  fallbackAnalysisType,
  existingAireTestType,
  forceAireContext = false,
}: {
  analysisNames: string[];
  analysisSubtypes?: string[];
  fallbackAnalysisType?: string | null;
  existingAireTestType?: string | null;
  forceAireContext?: boolean;
}): string | null {
  for (let i = 0; i < analysisNames.length; i++) {
    const name = (analysisNames[i] || '').trim();
    const subtype = (analysisSubtypes[i] || '').trim();
    const normName = normalizeAirTestName(name);
    const normSub = normalizeAirTestName(subtype);

    if (subtype && !isPabAnalysisName(subtype) && (isAirTestName(subtype) || isAirTestName(name) || forceAireContext)) {
      return isAirTestName(subtype) ? normSub : subtype;
    }
    if (isAirTestName(name)) {
      if (GENERIC_AIR_TEST_NAMES.has(normName)) {
        if (subtype) return subtype;
        if (existingAireTestType && existingAireTestType.trim() && !isPabAnalysisName(existingAireTestType)) {
          return existingAireTestType.trim();
        }
      }
      return normName;
    }
  }

  if (isAirTestName(fallbackAnalysisType)) {
    const normFallback = normalizeAirTestName(fallbackAnalysisType);
    if (
      GENERIC_AIR_TEST_NAMES.has(normFallback) &&
      existingAireTestType?.trim() &&
      !isPabAnalysisName(existingAireTestType)
    ) {
      return existingAireTestType.trim();
    }
    return normFallback;
  }

  if (forceAireContext) {
    const candidate = (
      analysisSubtypes.find(s => s && s.trim() !== '') ||
      analysisNames.find(n => n && n.trim() !== '') ||
      fallbackAnalysisType ||
      existingAireTestType ||
      ''
    ).trim();
    if (candidate && !isPabAnalysisName(candidate)) {
      return candidate.toUpperCase();
    }
  }

  if (existingAireTestType && existingAireTestType.trim() !== '' && !isPabAnalysisName(existingAireTestType)) {
    const nonEmptyNames = analysisNames.map(n => normalizeAirTestName(n)).filter(Boolean);
    const normExisting = normalizeAirTestName(existingAireTestType);
    if (nonEmptyNames.length === 0 || nonEmptyNames.includes(normExisting)) {
      return existingAireTestType.trim();
    }
  }

  return null;
}
