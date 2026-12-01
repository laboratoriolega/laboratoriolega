"use server";

import pool from '@/lib/db';
import { revalidatePath } from 'next/cache';
import { logAction } from './audit';
import { put } from '@vercel/blob';
import { getSession } from '@/lib/auth';
import { format } from 'date-fns';
import {
  AIR_TEST_NAMES,
  isAirTestName,
  isAireAppointment,
  resolveAireTestTypeForSave,
} from '@/lib/aires';

const ARG_TIMEZONE = 'America/Argentina/Buenos_Aires';

function toArgentinaDateStr(dateInput: string): string {
  const trimmed = (dateInput || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return trimmed.split('T')[0];
  return new Intl.DateTimeFormat('en-CA', { timeZone: ARG_TIMEZONE }).format(parsed);
}

function isArgentinaThursday(dateInput: string): boolean {
  const trimmed = (dateInput || '').trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T12:00:00-03:00`)
    : new Date(trimmed);
  if (isNaN(parsed.getTime())) return false;
  return new Intl.DateTimeFormat('en-US', { timeZone: ARG_TIMEZONE, weekday: 'short' }).format(parsed) === 'Thu';
}

function isCurvaAnalysisName(n?: string | null): boolean {
  if (!n) return false;
  const u = n.toUpperCase().trim();
  return u === 'CURVA' || u === 'CURVAS' || u === 'CURVA PAB' || u === 'CURVAS PAB' || u.startsWith('CURVAS PAB') || u.includes('CURVA');
}

async function assertAireDailyLimit(executor: any, appointmentDateInput: string, excludeId?: string) {
  const targetDateStr = toArgentinaDateStr(appointmentDateInput);
  const countRes = await executor.query(
    `SELECT COUNT(*) FROM appointments a
     WHERE DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') = $1::date
       AND (a.status IS NULL OR a.status != 'CANCELADO')
       AND COALESCE(a.is_domicilio, FALSE) = FALSE
       AND ($3::uuid IS NULL OR a.id != $3::uuid)
       AND (
         UPPER(TRIM(COALESCE(a.analysis_type, ''))) = ANY($2::text[])
         OR (
           a.aire_test_type IS NOT NULL
           AND TRIM(a.aire_test_type) != ''
           AND UPPER(a.aire_test_type) NOT LIKE '%PAB%'
           AND UPPER(a.aire_test_type) NOT LIKE '%CURVA%'
         )
         OR EXISTS (
           SELECT 1 FROM appointment_analyses aa
           WHERE aa.appointment_id = a.id
             AND UPPER(TRIM(COALESCE(aa.analysis_name, ''))) = ANY($2::text[])
         )
       )`,
    [targetDateStr, [...AIR_TEST_NAMES], excludeId || null]
  );
  if (parseInt(countRes.rows[0].count) >= 4) {
    throw new Error("Límite excedido: Solo se permiten 4 turnos de pruebas de aire por día.");
  }
}

async function assertThursdayCurvaLimit(executor: any, appointmentDateInput: string, excludeId?: string) {
  if (!isArgentinaThursday(appointmentDateInput)) return;
  const targetDateStr = toArgentinaDateStr(appointmentDateInput);
  const countRes = await executor.query(
    `SELECT COUNT(*) FROM appointments a
     WHERE DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') = $1::date
       AND ($2::uuid IS NULL OR a.id != $2::uuid)
       AND (a.status IS NULL OR a.status != 'CANCELADO')
       AND (
         UPPER(a.analysis_type) LIKE '%CURVA%' OR UPPER(a.aire_test_type) LIKE '%CURVA%'
         OR EXISTS (
           SELECT 1 FROM appointment_analyses aa
           WHERE aa.appointment_id = a.id AND (UPPER(aa.analysis_name) LIKE '%CURVA%' OR UPPER(aa.aire_test_subtype) LIKE '%CURVA%')
         )
       )`,
    [targetDateStr, excludeId || null]
  );
  if (parseInt(countRes.rows[0].count) >= 3) {
    throw new Error("Límite excedido: Solo se permiten 3 turnos de CURVA los días Jueves.");
  }
}

function serializePendingAppointmentRow(row: any) {
  return {
    ...row,
    appointment_date: row.appointment_date ? new Date(row.appointment_date).toISOString() : null,
    birth_date: row.birth_date ? new Date(row.birth_date).toISOString() : null,
    analyses: row.analyses || [],
  };
}

export async function getTodayAppointments(dateInput?: string) {
  try {
    const cleanDate = dateInput && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim()) ? dateInput.trim() : null;
    const res = await pool.query(`
      SELECT a.id, a.patient_id, a.appointment_date, a.status, a.analysis_type, a.aire_test_type,
             a.observations, a.is_domicilio, a.is_ingreso, a.professional_name,
             p.name, p.dni, p.phone, p.birth_date, p.address, p.email,
             COALESCE(NULLIF(a.health_insurance, ''), p.health_insurance) AS health_insurance,
             (
               SELECT json_agg(json_build_object('id', aa.id, 'name', aa.analysis_name, 'subtype', aa.aire_test_subtype, 'status', aa.status))
               FROM appointment_analyses aa
               WHERE aa.appointment_id = a.id
             ) as analyses
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      WHERE DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') = COALESCE($1::date, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date)
        AND (a.status IS NULL OR a.status NOT IN ('CANCELADO', 'COMPLETADO'))
        AND COALESCE(a.is_ingreso, FALSE) = FALSE
      ORDER BY a.appointment_date ASC, a.created_at ASC
    `, [cleanDate]);
    return { data: res.rows.map(serializePendingAppointmentRow), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function searchPendingAppointments(query: string) {
  try {
    const q = (query || '').trim();
    if (q.length < 2) return { data: [], error: null };
    const res = await pool.query(`
      SELECT a.id, a.patient_id, a.appointment_date, a.status, a.analysis_type, a.aire_test_type,
             a.observations, a.is_domicilio, a.is_ingreso, a.professional_name,
             p.name, p.dni, p.phone, p.birth_date, p.address, p.email,
             COALESCE(NULLIF(a.health_insurance, ''), p.health_insurance) AS health_insurance,
             (
               SELECT json_agg(json_build_object('id', aa.id, 'name', aa.analysis_name, 'subtype', aa.aire_test_subtype, 'status', aa.status))
               FROM appointment_analyses aa
               WHERE aa.appointment_id = a.id
             ) as analyses
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      WHERE (a.status IS NULL OR a.status NOT IN ('CANCELADO', 'COMPLETADO'))
        AND COALESCE(a.is_ingreso, FALSE) = FALSE
        AND DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') >= ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date - INTERVAL '45 days')
        AND (
          translate(p.name, 'ÁÉÍÓÚáéíóúÄËÏÖÜäëïöü', 'AEIOUaeiouAEIOUaeiou') ILIKE translate($1, 'ÁÉÍÓÚáéíóúÄËÏÖÜäëïöü', 'AEIOUaeiouAEIOUaeiou')
          OR p.dni ILIKE $1
          OR a.analysis_type ILIKE $1
          OR a.aire_test_type ILIKE $1
        )
      ORDER BY
        ABS(DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') - (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date) ASC,
        a.appointment_date ASC
      LIMIT 25
    `, [`%${q}%`]);
    return { data: res.rows.map(serializePendingAppointmentRow), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function findPendingAppointmentsForPatient({
  patientId,
  dni,
  name,
  targetDate,
}: {
  patientId?: string | null;
  dni?: string | null;
  name?: string | null;
  targetDate?: string | null;
}) {
  try {
    const cleanPatientId = patientId?.trim() || null;
    const cleanDni = (dni || '').trim();
    const cleanName = (name || '').trim();
    const cleanDate = targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate.trim())
      ? targetDate.trim()
      : toArgentinaDateStr(new Date().toISOString());

    const isRealNumericDni = /^\d{6,}$/.test(cleanDni);

    let wherePatientClause = '';
    const params: any[] = [cleanDate];

    if (cleanPatientId) {
      params.push(cleanPatientId);
      wherePatientClause = `a.patient_id = $${params.length}::uuid`;
    } else if (isRealNumericDni) {
      params.push(cleanDni);
      const dniParamIdx = params.length;
      if (cleanName.length >= 3) {
        params.push(cleanName);
        wherePatientClause = `(TRIM(p.dni) = $${dniParamIdx} OR UPPER(TRIM(p.name)) = UPPER(TRIM($${params.length})))`;
      } else {
        wherePatientClause = `TRIM(p.dni) = $${dniParamIdx}`;
      }
    } else if (cleanName.length >= 3) {
      params.push(cleanName);
      wherePatientClause = `UPPER(TRIM(p.name)) = UPPER(TRIM($${params.length}))`;
    } else {
      return { data: [], error: null };
    }

    const res = await pool.query(`
      SELECT a.id, a.patient_id, a.appointment_date, a.status, a.analysis_type, a.aire_test_type,
             a.observations, a.is_domicilio, a.is_ingreso, a.professional_name,
             p.name, p.dni, p.phone, p.birth_date, p.address, p.email,
             COALESCE(NULLIF(a.health_insurance, ''), p.health_insurance) AS health_insurance,
             (DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') = $1::date) as is_same_day,
             to_char(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') as fecha_ar,
             (
               SELECT json_agg(json_build_object('id', aa.id, 'name', aa.analysis_name, 'subtype', aa.aire_test_subtype, 'status', aa.status))
               FROM appointment_analyses aa
               WHERE aa.appointment_id = a.id
             ) as analyses
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      WHERE ${wherePatientClause}
        AND (a.status IS NULL OR a.status NOT IN ('CANCELADO', 'COMPLETADO'))
        AND COALESCE(a.is_ingreso, FALSE) = FALSE
        AND DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') BETWEEN ($1::date - INTERVAL '30 days') AND ($1::date + INTERVAL '30 days')
      ORDER BY
        (DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') = $1::date) DESC,
        ABS(DATE(a.appointment_date AT TIME ZONE 'America/Argentina/Buenos_Aires') - $1::date) ASC,
        a.appointment_date ASC
      LIMIT 10
    `, params);

    return { data: res.rows.map(serializePendingAppointmentRow), error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function getAppointments() {
  try {
    const res = await pool.query(`
      SELECT a.id, a.patient_id, a.appointment_date, a.status, a.analysis_type, a.aire_test_type, a.observations, a.evolution_notes, a.is_domicilio, a.is_ingreso, a.domicilio_address, a.google_maps_link,
             a.report_id, a.result_date, a.coseguro, a.particular_price, a.payment_method, a.professional_name, a.checkbox_checked,
             (
               SELECT json_agg(json_build_object('id', ad.id, 'url', ad.document_url, 'filename', ad.filename, 'analysis_id', ad.analysis_id))
               FROM appointment_documents ad
               WHERE ad.appointment_id = a.id
             ) as documents,
             (
               SELECT json_agg(json_build_object('id', aa.id, 'name', aa.analysis_name, 'subtype', aa.aire_test_subtype, 'status', aa.status))
               FROM appointment_analyses aa
               WHERE aa.appointment_id = a.id
             ) as analyses,
             p.name, p.dni, p.phone, a.indications_sent,
             COALESCE(NULLIF(a.health_insurance, ''), p.health_insurance) AS health_insurance
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      ORDER BY a.appointment_date ASC
    `);
    return { 
      data: res.rows.filter(row => row && row.id).map(row => ({
        ...row,
        appointment_date: row.appointment_date ? new Date(row.appointment_date).toISOString() : null,
        status: row.status || 'AGENDADO',
        documents: row.documents || [],
        has_document: (row.documents && row.documents.length > 0)
      })), 
      error: null 
    };
  } catch (error: any) {
    console.error("Error fetching appointments:", error);
    return { data: null, error: error.message };
  }
}

export async function deleteDocument(docId: number) {
  try {
    await pool.query('DELETE FROM appointment_documents WHERE id = $1', [docId]);
    revalidatePath("/");
    revalidatePath("/calendario");
    return { success: true };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function createAppointment(formData: FormData) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    const name = (formData.get("name") as string)?.toUpperCase().trim();
    const dni = formData.get("dni") as string;
    const phone = formData.get("phone") as string;
    const email = formData.get("email") as string;
    const health_insurance = formData.get("health_insurance") as string;
    const appointment_date = formData.get("appointment_date") as string;
    const analysis_type = formData.get("analysis_type") as string;
    const raw_aire_test_type = (formData.get("aire_test_type") as string) || '';
    const isAireContext = formData.get("aire_context") === "true";
    const observations = formData.get("observations") as string;
    const is_domicilio = formData.get("is_domicilio") === "true";
    const domicilio_address = formData.get("domicilio_address") as string;
    const google_maps_link = domicilio_address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(domicilio_address)}` : null;
    const files = formData.getAll("document") as File[];

    const analysisNames = formData.getAll("analysis_name") as string[];
    const analysisSubtypes = formData.getAll("aire_test_subtype") as string[];

    const aire_test_type = resolveAireTestTypeForSave({
      analysisNames: analysisNames.length > 0 ? analysisNames : (analysis_type ? [analysis_type] : []),
      analysisSubtypes: analysisSubtypes.length > 0 ? analysisSubtypes : (raw_aire_test_type ? [raw_aire_test_type] : []),
      fallbackAnalysisType: analysis_type,
      existingAireTestType: raw_aire_test_type || null,
      forceAireContext: isAireContext,
    });

    // Turn limit for 'Aires' (Max 4 per day)
    const isAireAppointmentBooking = !is_domicilio && (
      Boolean(aire_test_type) ||
      isAirTestName(analysis_type) ||
      analysisNames.some(isAirTestName)
    );
    if (isAireAppointmentBooking) {
      await assertAireDailyLimit(client, appointment_date);
    }

    // Turn limit for 'CURVA' (Max 3 on Thursdays)
    if (isCurvaAnalysisName(analysis_type) || analysisNames.some(isCurvaAnalysisName) || analysisSubtypes.some(isCurvaAnalysisName)) {
      await assertThursdayCurvaLimit(client, appointment_date);
    }

    // Find or Create patient. 
    // We search by DNI AND Name to allow multiple people to share a DNI (like a placeholder '.')
    let patientRes = await client.query(
      "SELECT id FROM patients WHERE dni = $1 AND UPPER(name) = UPPER($2)",
      [dni, name]
    );

    let patientId;
    if (patientRes.rows.length > 0) {
      patientId = patientRes.rows[0].id;
      // Update contact fields; health_insurance on patients is kept as "last known" for autocomplete
      await client.query(
        "UPDATE patients SET email = $1, phone = $2, health_insurance = $3 WHERE id = $4",
        [email, phone, health_insurance, patientId]
      );
    } else {
      const session = await getSession() as any;
      const creatorName = session?.full_name || session?.username || "Sistema";
      const newPatientRes = await client.query(
        "INSERT INTO patients (name, dni, email, phone, health_insurance, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        [name, dni, email, phone, health_insurance, creatorName]
      );
      patientId = newPatientRes.rows[0].id;
    }

    // Insert Appointment — health_insurance is stored immutably on this row
    const aptRes = await client.query(
      'INSERT INTO appointments (patient_id, appointment_date, analysis_type, aire_test_type, observations, is_domicilio, domicilio_address, google_maps_link, health_insurance) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULLIF($9, \'\')) RETURNING id',
      [patientId, appointment_date, analysis_type, aire_test_type, observations, is_domicilio, domicilio_address, google_maps_link, health_insurance]
    );
    const appointmentId = aptRes.rows[0].id;

    // Upsert OS into patient history
    if (patientId && health_insurance) {
      await client.query(
        `INSERT INTO patient_health_insurances (patient_id, health_insurance, last_used_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (patient_id, health_insurance)
         DO UPDATE SET last_used_at = NOW()`,
        [patientId, health_insurance]
      );
    }

    // Insert Analyses (Multiple)

    if (analysisNames.length > 0) {
      for (let i = 0; i < analysisNames.length; i++) {
        await client.query(
          "INSERT INTO appointment_analyses (appointment_id, analysis_name, aire_test_subtype) VALUES ($1, $2, $3)",
          [appointmentId, analysisNames[i], analysisSubtypes[i] || null]
        );
      }
    } else {
      // Fallback to the single analysis_type if no array provided (legacy or single field)
      await client.query(
        "INSERT INTO appointment_analyses (appointment_id, analysis_name, aire_test_subtype) VALUES ($1, $2, $3)",
        [appointmentId, analysis_type, aire_test_type]
      );
    }

    // Upload to Vercel Blob and Insert to documents table
    for (const file of files) {
      if (file && file.size > 0) {
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`El archivo ${file.name} es demasiado grande (Máximo 10MB).`);
        }
        const ext = file.name.split('.').pop() || 'bin';
        const filename = `pedidos/${Date.now()}-${dni}-${Math.random().toString(36).substring(7)}.${ext}`;
        const blob = await put(filename, file, { access: 'private' });
        
        await client.query(
          'INSERT INTO appointment_documents (appointment_id, document_url, filename) VALUES ($1, $2, $3)',
          [appointmentId, blob.url, file.name]
        );
      }
    }

    await client.query('COMMIT');
    
    await logAction("CREATE_APPOINTMENT", { patient_name: name, dni, analysis_type });

    revalidatePath("/");
    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-pab");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/pacientes", "layout");

    return { success: true };
  } catch (error: any) {
    await client.query('ROLLBACK');
    console.error("Error creating appointment:", error);
    return { error: error.message };
  } finally {
    client.release();
  }
}

export async function updateEvolution(formData: FormData) {
  const id = formData.get("id");
  const status = formData.get("status");
  const evolution_notes = formData.get("evolution_notes");

  try {
    await pool.query(
      'UPDATE appointments SET status = $1, evolution_notes = $2 WHERE id = $3',
      [status, evolution_notes, id]
    );

    await logAction("UPDATE_EVOLUTION", { appointment_id: id, new_status: status });

    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-pab");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/ingresos");
    revalidatePath("/");
    revalidatePath("/pacientes", "layout");
    
    return { success: true };
  } catch (error: any) {
    console.error("Evolution error:", error);
    return { error: error.message };
  }
}

export async function updateAppointment(formData: FormData) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    const id = formData.get("id") as string;
    const appointment_date = formData.get("appointment_date") as string;
    const analysisNamesRaw = formData.getAll("analysis_name") as string[];
    const analysisSubtypes = formData.getAll("aire_test_subtype") as string[];
    const analysis_type = (formData.get("analysis_type") as string) || analysisNamesRaw[0] || null;
    const explicitAireType = (formData.get("aire_test_type") as string) || '';
    const isAireContext = formData.get("aire_context") === "true";
    const health_insurance = formData.get("health_insurance") as string;
    const observations = formData.get("observations") as string;
    const is_domicilio = formData.get("is_domicilio") === "true";
    const domicilio_address = formData.get("domicilio_address") as string;
    const google_maps_link = domicilio_address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(domicilio_address)}` : null;
    const files = formData.getAll("document") as File[];
    const reschedule_reason = formData.get("reschedule_reason") as string;

    const existingRes = await client.query(
      "SELECT aire_test_type FROM appointments WHERE id = $1",
      [id]
    );
    const existingAireTestType = existingRes.rows[0]?.aire_test_type || null;

    const effectiveSubtypes = explicitAireType
      ? [explicitAireType, ...analysisSubtypes.slice(1)]
      : analysisSubtypes;

    const aire_test_type = resolveAireTestTypeForSave({
      analysisNames: analysisNamesRaw.length > 0 ? analysisNamesRaw : (analysis_type ? [analysis_type] : []),
      analysisSubtypes: effectiveSubtypes,
      fallbackAnalysisType: analysis_type,
      existingAireTestType,
      forceAireContext: isAireContext,
    });

    // Check limit if changing type to an air test or changing date for an air test appointment
    const isAireAppointmentUpdate = !is_domicilio && (
      Boolean(aire_test_type) ||
      isAirTestName(analysis_type) ||
      analysisNamesRaw.some(isAirTestName)
    );
    if (isAireAppointmentUpdate) {
      await assertAireDailyLimit(client, appointment_date, id);
    }

    // Turn limit for 'CURVA' (Max 3 on Thursdays)
    const analysisNames = analysisNamesRaw;
    if (isCurvaAnalysisName(analysis_type) || analysisNames.some(isCurvaAnalysisName) || analysisSubtypes.some(isCurvaAnalysisName)) {
      await assertThursdayCurvaLimit(client, appointment_date, id);
    }

    const rescheduleText = reschedule_reason ? `\n[REPROGRAMACIÓN ${format(new Date(), "dd/MM")}] Motivo: ${reschedule_reason}` : '';

    await client.query(
      `UPDATE appointments a
       SET appointment_date = $1, analysis_type = $2, aire_test_type = $3, observations = $4, is_domicilio = $5, domicilio_address = $6, google_maps_link = $7,
           health_insurance = NULLIF($9, ''),
           evolution_notes = COALESCE(evolution_notes, '') || $10
       FROM patients p
       WHERE a.patient_id = p.id AND a.id = $8`,
      [appointment_date, analysis_type, aire_test_type, observations, is_domicilio, domicilio_address, google_maps_link, id, health_insurance, rescheduleText]
    );

    // Sync Multiple Analyses

    if (analysisNames.length > 0) {
      // Delete old ones first
      await client.query("DELETE FROM appointment_analyses WHERE appointment_id = $1", [id]);
      
      for (let i = 0; i < analysisNames.length; i++) {
        if (analysisNames[i]) {
          const itemSubtype =
            (analysisSubtypes[i] && analysisSubtypes[i].trim() !== '' ? analysisSubtypes[i].trim() : null) ||
            ((isAirTestName(analysisNames[i]) || (isAireContext && analysisNames.length === 1)) ? aire_test_type : null);
          await client.query(
            "INSERT INTO appointment_analyses (appointment_id, analysis_name, aire_test_subtype) VALUES ($1, $2, $3)",
            [id, analysisNames[i], itemSubtype]
          );
        }
      }
    } else if (analysis_type) {
      // Legacy fallback
      await client.query("DELETE FROM appointment_analyses WHERE appointment_id = $1", [id]);
      await client.query(
        "INSERT INTO appointment_analyses (appointment_id, analysis_name, aire_test_subtype) VALUES ($1, $2, $3)",
        [id, analysis_type, aire_test_type]
      );
    }

    // Update patients.health_insurance as "last known" for autocomplete in future forms
    await client.query(
      `UPDATE patients SET health_insurance = $1 WHERE id = (SELECT patient_id FROM appointments WHERE id = $2)`,
      [health_insurance, id]
    );

    // Upsert OS into patient history
    const aptPatientRes = await client.query('SELECT patient_id FROM appointments WHERE id = $1', [id]);
    const aptPatientId = aptPatientRes.rows[0]?.patient_id;
    if (aptPatientId && health_insurance) {
      await client.query(
        `INSERT INTO patient_health_insurances (patient_id, health_insurance, last_used_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (patient_id, health_insurance)
         DO UPDATE SET last_used_at = NOW()`,
        [aptPatientId, health_insurance]
      );
    }

    // Get patient DNI for filename
    const patientRes = await client.query('SELECT dni FROM patients WHERE id = (SELECT patient_id FROM appointments WHERE id = $1)', [id]);
    const dni = patientRes.rows[0].dni;

    // Upload new files
    for (const file of files) {
      if (file && file.size > 0) {
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`El archivo ${file.name} es demasiado grande (Máximo 10MB).`);
        }
        const ext = file.name.split('.').pop() || 'bin';
        const filename = `pedidos/${Date.now()}-${dni}-${Math.random().toString(36).substring(7)}.${ext}`;
        const blob = await put(filename, file, { access: 'private' });
        
        await client.query(
          'INSERT INTO appointment_documents (appointment_id, document_url, filename) VALUES ($1, $2, $3)',
          [id, blob.url, file.name]
        );
      }
    }

    await client.query('COMMIT');
    await logAction("UPDATE_APPOINTMENT", { appointment_id: id, analysis_type });

    revalidatePath("/");
    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-pab");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/ingresos");
    revalidatePath("/pacientes", "layout");

    return { success: true };
  } catch (error: any) {
    await client.query('ROLLBACK');
    console.error("Update appointment error:", error);
    return { error: error.message };
  } finally {
    client.release();
  }
}

export async function moveAppointment(appointmentId: string, newDate: string, reason: string) {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autorizado");

    // Get current data for logging and logic
    const current = await pool.query(`
      SELECT p.name, a.analysis_type, a.aire_test_type, a.is_domicilio,
             (
               SELECT json_agg(json_build_object('name', aa.analysis_name, 'subtype', aa.aire_test_subtype))
               FROM appointment_analyses aa
               WHERE aa.appointment_id = a.id
             ) as analyses,
             (SELECT COUNT(*) FROM appointment_analyses aa WHERE aa.appointment_id = a.id AND (UPPER(aa.analysis_name) LIKE '%CURVA%' OR UPPER(aa.aire_test_subtype) LIKE '%CURVA%')) as is_curva
      FROM appointments a JOIN patients p ON a.patient_id = p.id WHERE a.id = $1
    `, [appointmentId]);
    const apt = current.rows[0];

    // Check limit if moving an air test
    if (apt && isAireAppointment(apt)) {
      await assertAireDailyLimit(pool, newDate, appointmentId);
    }

    // Turn limit for 'CURVA' (Max 3 on Thursdays)
    const isCurva = isCurvaAnalysisName(apt?.analysis_type) || isCurvaAnalysisName(apt?.aire_test_type) || (apt?.is_curva || 0) > 0;
    if (isCurva) {
      await assertThursdayCurvaLimit(pool, newDate, appointmentId);
    }

    await pool.query(
      "UPDATE appointments SET appointment_date = $1, evolution_notes = COALESCE(evolution_notes, '') || '\n' || $2 WHERE id = $3",
      [newDate, `[REPROGRAMACIÓN ${format(new Date(), "dd/MM")}] Motivo: ${reason}`, appointmentId]
    );

    await logAction("MOVE_APPOINTMENT", { 
      appointment_id: appointmentId, 
      patient_name: apt?.name, 
      new_date: newDate,
      reason 
    });

    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-pab");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/ingresos");
    revalidatePath("/");
    revalidatePath("/pacientes", "layout");

    return { success: true };
  } catch (error: any) {
    console.error("Move appointment error:", error);
    return { error: error.message };
  }
}

export async function deleteAppointment(id: string) {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autorizado");

    // Get info for logging before deleting
    const current = await pool.query("SELECT p.name FROM appointments a JOIN patients p ON a.patient_id = p.id WHERE a.id = $1", [id]);
    const name = current.rows[0]?.name || "Desconocido";

    await pool.query("DELETE FROM appointment_documents WHERE appointment_id = $1", [id]);
    await pool.query("DELETE FROM appointments WHERE id = $1", [id]);

    await logAction("DELETE_APPOINTMENT", { appointment_id: id, patient_name: name });

    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-pab");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/ingresos");
    revalidatePath("/");
    revalidatePath("/turnos-lista");
    revalidatePath("/pacientes", "layout");

    return { success: true };
  } catch (error: any) {
    console.error("Delete appointment error:", error);
    return { error: error.message };
  }
}
export async function updateAppointmentStatus(id: string, status: string, reason?: string) {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autorizado");

    if (reason) {
      await pool.query(
        "UPDATE appointments SET status = $1, observations = COALESCE(observations, '') || $2 WHERE id = $3",
        [status, `\n[${status} - ${format(new Date(), "dd/MM")}] Motivo: ${reason}`, id]
      );
    } else {
      await pool.query("UPDATE appointments SET status = $1 WHERE id = $2", [status, id]);
    }

    await logAction("UPDATE_APPOINTMENT_STATUS", { 
      appointment_id: id, 
      new_status: status,
      reason: reason || null
    });

    revalidatePath("/");
    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-pab");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/ingresos");
    revalidatePath("/pacientes", "layout");

    return { success: true };
  } catch (error: any) {
    console.error("Update status error:", error);
    return { error: error.message };
  }
}

export async function toggleIndicationsStatus(id: string, status: boolean) {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autorizado");

    await pool.query("UPDATE appointments SET indications_sent = $1 WHERE id = $2", [status, id]);

    await logAction("UPDATE_INDICATIONS_STATUS", { 
      appointment_id: id, 
      indications_sent: status 
    });

    revalidatePath("/");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/listados/indicaciones");
    
    return { success: true };
  } catch (error: any) {
    console.error("Toggle indications error:", error);
    return { error: error.message };
  }
}

// --- DÍAS BLOQUEADOS (Feriados / Sin atención) — shared across all calendars ---

export async function ensureBlockedDaysTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS blocked_days (
        id SERIAL PRIMARY KEY,
        fecha DATE NOT NULL,
        descripcion TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        created_by VARCHAR(100),
        calendar_type VARCHAR(50) NOT NULL DEFAULT 'general'
      );
    `);
    await pool.query(`
      ALTER TABLE blocked_days ADD COLUMN IF NOT EXISTS created_by VARCHAR(100);
      ALTER TABLE blocked_days ADD COLUMN IF NOT EXISTS calendar_type VARCHAR(50) NOT NULL DEFAULT 'general';
    `);

    // Drop unique constraint on fecha alone if present
    await pool.query(`
      ALTER TABLE blocked_days DROP CONSTRAINT IF EXISTS blocked_days_fecha_key;
    `).catch(() => {});

    // Ensure composite unique constraint on (fecha, calendar_type)
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'blocked_days_fecha_calendar_type_key'
        ) THEN
          ALTER TABLE blocked_days ADD CONSTRAINT blocked_days_fecha_calendar_type_key UNIQUE (fecha, calendar_type);
        END IF;
      END $$;
    `).catch(() => {});

    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function getBlockedDays(calendarType?: string) {
  try {
    let query = "SELECT * FROM blocked_days";
    const params: any[] = [];
    if (calendarType) {
      query += " WHERE calendar_type = $1";
      params.push(calendarType);
    }
    query += " ORDER BY fecha ASC";
    const res = await pool.query(query, params);
    const data = res.rows.map(r => ({
      ...r,
      fecha: r.fecha instanceof Date
        ? r.fecha.toISOString().slice(0, 10)
        : String(r.fecha).slice(0, 10),
    }));
    return { data, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export async function createBlockedDay(fecha: string, descripcion: string, calendarType: string = 'general') {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autenticado");
    const userIdentifier = session.username || session.name || "sistema";
    await pool.query(
      `INSERT INTO blocked_days (fecha, descripcion, created_by, calendar_type) 
       VALUES ($1, $2, $3, $4) 
       ON CONFLICT (fecha, calendar_type) DO UPDATE SET 
         descripcion = EXCLUDED.descripcion,
         created_by = COALESCE(blocked_days.created_by, EXCLUDED.created_by)`,
      [fecha, descripcion || null, userIdentifier, calendarType || 'general']
    );
    await logAction("CREATE_BLOCKED_DAY", { fecha, descripcion, created_by: userIdentifier, calendar_type: calendarType });
    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/calendario-pab");
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteBlockedDay(id: number) {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autenticado");
    const dayRes = await pool.query("SELECT fecha, descripcion FROM blocked_days WHERE id = $1", [id]);
    const day = dayRes.rows[0];

    await pool.query("DELETE FROM blocked_days WHERE id = $1", [id]);

    if (day) {
      const fechaStr = day.fecha instanceof Date ? day.fecha.toISOString().slice(0, 10) : String(day.fecha).slice(0, 10);
      await logAction("DELETE_BLOCKED_DAY", { id, fecha: fechaStr, descripcion: day.descripcion, deleted_by: session.username });
    }

    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/calendario-pab");
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function updateBlockedDay(id: number, descripcion: string) {
  try {
    const session = await getSession() as any;
    if (!session) throw new Error("No autenticado");
    await pool.query(
      "UPDATE blocked_days SET descripcion = $1 WHERE id = $2",
      [descripcion || null, id]
    );
    await logAction("UPDATE_BLOCKED_DAY", { id, descripcion, updated_by: session.username });
    revalidatePath("/calendario");
    revalidatePath("/calendario-aire");
    revalidatePath("/calendario-domicilio");
    revalidatePath("/calendario-pab");
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

