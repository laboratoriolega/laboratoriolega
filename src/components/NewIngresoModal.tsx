"use client";

import { useState, useEffect, useRef } from "react";
import { Search, ChevronRight, X, Calendar, Link2, Unlink, CheckCircle2, AlertCircle } from "lucide-react";
import HealthInsuranceInput from "./HealthInsuranceInput";
import ProfesionalInput from "./ProfesionalInput";
import TipoAnalisisInput from "./TipoAnalisisInput";
import { searchPatients } from "@/actions/medical_results";
import { getTodayAppointments, searchPendingAppointments, findPendingAppointmentsForPatient } from "@/actions/appointments";
import { createIngreso, getNextReportId } from "@/actions/ingresos";
import { isAireAppointment, isAirTestName, normalizeAirTestName } from "@/lib/aires";
import PatientInsuranceSelector from "./PatientInsuranceSelector";

const ARG_TIME_ZONE = "America/Argentina/Buenos_Aires";

function toArDateInput(val?: string | Date | null): string {
  const dt = val ? new Date(val) : new Date();
  if (isNaN(dt.getTime())) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: ARG_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ARG_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

function formatArDate(val?: string | Date | null): string {
  if (!val) return "";
  const dt = new Date(val);
  if (isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: ARG_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(dt);
}

function formatArTime(val?: string | Date | null): string {
  if (!val) return "";
  const dt = new Date(val);
  if (isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: ARG_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
}

function toBirthDateInput(val?: string | Date | null): string {
  if (!val) return "";
  const dt = new Date(val);
  if (isNaN(dt.getTime())) return "";
  return dt.toISOString().split("T")[0];
}

function formatAppointmentAnalysesSummary(apt: any): string {
  if (Array.isArray(apt?.analyses) && apt.analyses.length > 0) {
    const names = apt.analyses.map((a: any) => a?.name).filter(Boolean);
    if (names.length > 0) return names.join(" + ");
  }
  return apt?.analysis_type || "";
}

function studiesAreCompatibleWithAppointment(
  typedAnalyses: { name: string; subtype: string }[],
  apt: any
): boolean {
  const nonEmptyTyped = typedAnalyses.map(a => (a?.name || "").trim()).filter(Boolean);
  if (nonEmptyTyped.length === 0) return true;

  const aptNames: string[] = Array.isArray(apt?.analyses) && apt.analyses.length > 0
    ? apt.analyses.map((a: any) => (a?.name || "").trim()).filter(Boolean)
    : [(apt?.analysis_type || "").trim()].filter(Boolean);

  const aptIsAire = isAireAppointment(apt);

  return nonEmptyTyped.some(typed => {
    const typedNorm = typed.toUpperCase();
    if (aptIsAire && isAirTestName(typed)) return true;
    return aptNames.some(ap => {
      const apNorm = ap.toUpperCase();
      return apNorm === typedNorm || apNorm.includes(typedNorm) || typedNorm.includes(apNorm);
    });
  });
}

interface NewIngresoModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingIngreso?: any;
}

const PAYMENT_METHODS = ['EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'QR'];

function PaymentMethodSelector({ label, selectedMethods, onChange, inputName }: {
  label: string;
  selectedMethods: string[];
  onChange: (methods: string[]) => void;
  inputName: string;
}) {
  function toggle(m: string) {
    onChange(selectedMethods.includes(m) ? selectedMethods.filter(x => x !== m) : [...selectedMethods, m]);
  }

  return (
    <div>
      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>{label}</label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {PAYMENT_METHODS.map(m => (
          <button
            key={m}
            type="button"
            onClick={() => toggle(m)}
            style={{
              padding: '0.3rem 0.75rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
              border: `1px solid ${selectedMethods.includes(m) ? 'var(--primary)' : 'var(--glass-border)'}`,
              background: selectedMethods.includes(m) ? 'rgba(14, 165, 233, 0.15)' : 'transparent',
              color: selectedMethods.includes(m) ? 'var(--primary)' : 'var(--text-muted)',
              transition: 'all 0.15s',
            }}
          >
            {m}
          </button>
        ))}
      </div>
      <input type="hidden" name={inputName} value={selectedMethods.join(',')} />
    </div>
  );
}

export default function NewIngresoModal({ isOpen, onClose, editingIngreso }: NewIngresoModalProps) {
  const [analyses, setAnalyses] = useState<{name: string, subtype: string}[]>([{name: "", subtype: ""}]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [nextReportId, setNextReportId] = useState("");
  const [todayAppointments, setTodayAppointments] = useState<any[]>([]);
  const [loadingToday, setLoadingToday] = useState(false);
  const [selectedTurnoDate, setSelectedTurnoDate] = useState<string>(() => toArDateInput());
  const [pendingSearchQuery, setPendingSearchQuery] = useState("");
  const [pendingSearchResults, setPendingSearchResults] = useState<any[]>([]);
  const [loadingPendingSearch, setLoadingPendingSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [mode, setMode] = useState<"sin_turno" | "con_turno">("sin_turno");

  useEffect(() => {
    if (editingIngreso) {
      setSelectedPatient(editingIngreso);
      setMode("sin_turno");
      if (editingIngreso.analyses && editingIngreso.analyses.length > 0) {
        setAnalyses(editingIngreso.analyses.map((a: any) => ({ name: a.name, subtype: a.subtype })));
      } else {
        setAnalyses([{ name: editingIngreso.analysis_type || "", subtype: editingIngreso.aire_test_type || "" }]);
      }
    } else {
      setSelectedPatient(null);
      setMode("sin_turno");
      setAnalyses([{ name: "", subtype: "" }]);
      setSelectedTurnoDate(toArDateInput());
      setPendingSearchQuery("");
      setPendingSearchResults([]);
      if (isOpen) fetchNextId();
    }
  }, [editingIngreso, isOpen]);

  useEffect(() => {
    if (!editingIngreso && selectedPatient) {
      if (selectedPatient.analyses && selectedPatient.analyses.length > 0) {
        setAnalyses(selectedPatient.analyses.map((a: any) => ({ name: a.name, subtype: a.subtype })));
      } else {
        setAnalyses([{ name: selectedPatient.analysis_type || "", subtype: selectedPatient.aire_test_type || "" }]);
      }
    }
  }, [selectedPatient, editingIngreso]);

  async function fetchNextId() {
    const res = await getNextReportId();
    if (res.success && res.nextId) setNextReportId(res.nextId);
  }

  useEffect(() => {
    if (isOpen && mode === "con_turno" && !editingIngreso) {
      fetchToday(selectedTurnoDate);
    }
  }, [isOpen, mode, editingIngreso, selectedTurnoDate]);

  async function fetchToday(dateStr?: string) {
    setLoadingToday(true);
    const res = await getTodayAppointments(dateStr || undefined);
    if (res.data) setTodayAppointments(res.data);
    setLoadingToday(false);
  }

  useEffect(() => {
    if (!isOpen || mode !== "con_turno" || editingIngreso) return;
    const q = pendingSearchQuery.trim();
    if (q.length < 2) {
      setPendingSearchResults([]);
      setLoadingPendingSearch(false);
      return;
    }
    let cancelled = false;
    setLoadingPendingSearch(true);
    const t = setTimeout(async () => {
      const res = await searchPendingAppointments(q);
      if (!cancelled) {
        setPendingSearchResults(res.data || []);
        setLoadingPendingSearch(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [pendingSearchQuery, isOpen, mode, editingIngreso]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (searchQuery.length > 2) handlePatientSearch();
      else setSearchResults([]);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  async function handlePatientSearch() {
    const res = await searchPatients(searchQuery);
    if (res.data) setSearchResults(res.data);
  }

  function autofillPatient(patient: any) {
    setSelectedPatient(patient);
    setSearchQuery("");
    setSearchResults([]);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const formData = new FormData(e.currentTarget);
    try {
      const res = await createIngreso(formData);
      if (res.error) setError(res.error);
      else onClose();
    } catch (err: any) {
      setError(err.message || "Error al cargar ingreso");
    } finally {
      setLoading(false);
    }
  }

  if (!isOpen) return null;

  const inputStyle = {
    width: "100%", padding: "0.75rem 1rem", borderRadius: "8px",
    border: "1px solid var(--glass-border)", background: 'var(--input-bg, rgba(255, 255, 255, 0.05))',
    color: 'var(--text-main)', fontSize: "0.9rem", outline: "none", transition: 'all 0.2s'
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
      padding: '1rem', animation: 'fadeIn 0.2s ease'
    }}>
      <div className="glass-panel" style={{
        width: '100%', maxWidth: '750px', maxHeight: '92vh', background: 'var(--glass-bg)',
        overflowY: 'auto', position: 'relative', borderRadius: '24px', border: '1px solid var(--glass-border)',
        backdropFilter: 'blur(20px)', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)'
      }}>
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, background: 'var(--glass-bg)', zIndex: 10, backdropFilter: 'blur(10px)' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary)' }}>
              {editingIngreso ? 'Editar Ingreso' : 'Nuevo Ingreso'}
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
              {editingIngreso ? 'Modificá los datos del ingreso' : 'Registrá la entrada de un paciente al laboratorio'}
            </p>
          </div>
          <button onClick={onClose} style={{ color: '#64748b', cursor: 'pointer' }}><X size={20} /></button>
        </div>

        <div style={{ padding: '1.5rem' }}>
          {!editingIngreso && (
            <div style={{ display: 'flex', gap: '1rem', marginBottom: '2rem' }}>
              {(['sin_turno', 'con_turno'] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setSelectedPatient(null);
                    setAnalyses([{ name: "", subtype: "" }]);
                    setPendingSearchQuery("");
                    setPendingSearchResults([]);
                  }}
                  style={{
                    flex: 1, padding: '1rem', borderRadius: '12px', fontWeight: 700, cursor: 'pointer',
                    background: mode === m ? 'var(--primary)' : 'rgba(255,255,255,0.05)',
                    color: mode === m ? 'white' : 'var(--text-muted)',
                    border: mode === m ? 'none' : '1px solid var(--glass-border)', transition: 'all 0.2s'
                  }}
                >
                  {m === 'sin_turno' ? 'SIN TURNO (Manual)' : 'CON TURNO (Agendados)'}
                </button>
              ))}
            </div>
          )}

          {mode === "con_turno" && !editingIngreso ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {!selectedPatient ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', alignItems: 'center' }}>
                    <div style={{ position: 'relative' }}>
                      <Search size={16} style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }} />
                      <input
                        type="text"
                        value={pendingSearchQuery}
                        onChange={(e) => setPendingSearchQuery(e.target.value)}
                        placeholder="Buscar turno pendiente (paciente, DNI o estudio, cualquier fecha)..."
                        style={{ ...inputStyle, paddingLeft: '2.35rem', paddingTop: '0.6rem', paddingBottom: '0.6rem' }}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <Calendar size={16} color="var(--text-muted)" />
                      <input
                        type="date"
                        value={selectedTurnoDate}
                        onChange={(e) => setSelectedTurnoDate(e.target.value)}
                        title="Filtrar turnos pendientes por fecha"
                        style={{ ...inputStyle, width: 'auto', padding: '0.55rem 0.75rem' }}
                      />
                    </div>
                  </div>

                  {pendingSearchQuery.trim().length >= 2 ? (
                    <>
                      <h4 style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>
                        Turnos pendientes que coinciden con &ldquo;{pendingSearchQuery.trim()}&rdquo;:
                      </h4>
                      {loadingPendingSearch ? (
                        <p style={{ color: 'var(--text-muted)' }}>Buscando turnos pendientes...</p>
                      ) : (
                        pendingSearchResults.map(apt => {
                          const aptIsAire = isAireAppointment(apt);
                          const aptSummary = formatAppointmentAnalysesSummary(apt);
                          const isOtherDate = toArDateInput(apt.appointment_date) !== selectedTurnoDate;
                          return (
                            <div
                              key={apt.id}
                              onClick={() => setSelectedPatient(apt)}
                              style={{ padding: '1.1rem 1.25rem', border: '1px solid var(--glass-border)', borderRadius: '16px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255,255,255,0.02)', transition: 'all 0.2s' }}
                              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(14, 165, 233, 0.06)'}
                              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.02)'}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: '1rem' }}>{apt.name}</span>
                                  {aptIsAire && (
                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: '999px', background: 'rgba(14, 165, 233, 0.16)', color: 'var(--primary)', border: '1px solid rgba(14, 165, 233, 0.35)' }}>
                                      Aire
                                    </span>
                                  )}
                                  {apt.is_domicilio && (
                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: '999px', background: 'rgba(168, 85, 247, 0.14)', color: '#c084fc', border: '1px solid rgba(168, 85, 247, 0.3)' }}>
                                      Domicilio
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.84rem', color: 'var(--text-main)', fontWeight: 600 }}>
                                  {aptSummary}
                                </div>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                                  <span style={{ fontWeight: isOtherDate ? 800 : 600, color: isOtherDate ? '#f59e0b' : 'var(--text-muted)' }}>
                                    {formatArDate(apt.appointment_date)} {formatArTime(apt.appointment_date)} hs
                                  </span>
                                  <span>DNI: {apt.dni || 'S/D'}</span>
                                  {apt.health_insurance && <span>OS: {apt.health_insurance}</span>}
                                </div>
                              </div>
                              <ChevronRight size={20} color="var(--primary)" />
                            </div>
                          );
                        })
                      )}
                      {pendingSearchResults.length === 0 && !loadingPendingSearch && (
                        <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1.5rem' }}>
                          No se encontraron turnos pendientes para esa búsqueda.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <h4 style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>
                        Turnos pendientes del {selectedTurnoDate === toArDateInput() ? 'día de hoy' : formatArDate(`${selectedTurnoDate}T12:00:00-03:00`)}:
                      </h4>
                      {loadingToday ? <p style={{ color: 'var(--text-muted)' }}>Cargando turnos...</p> : (
                        todayAppointments.map(apt => {
                          const aptIsAire = isAireAppointment(apt);
                          const aptSummary = formatAppointmentAnalysesSummary(apt);
                          return (
                            <div
                              key={apt.id}
                              onClick={() => setSelectedPatient(apt)}
                              style={{ padding: '1.1rem 1.25rem', border: '1px solid var(--glass-border)', borderRadius: '16px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255,255,255,0.02)', transition: 'all 0.2s' }}
                              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(14, 165, 233, 0.06)'}
                              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.02)'}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: '1rem' }}>{apt.name}</span>
                                  {aptIsAire && (
                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: '999px', background: 'rgba(14, 165, 233, 0.16)', color: 'var(--primary)', border: '1px solid rgba(14, 165, 233, 0.35)' }}>
                                      Aire
                                    </span>
                                  )}
                                  {apt.is_domicilio && (
                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: '999px', background: 'rgba(168, 85, 247, 0.14)', color: '#c084fc', border: '1px solid rgba(168, 85, 247, 0.3)' }}>
                                      Domicilio
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.84rem', color: 'var(--text-main)', fontWeight: 600 }}>
                                  {aptSummary}
                                </div>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                                  <span>{formatArTime(apt.appointment_date)} hs</span>
                                  <span>DNI: {apt.dni || 'S/D'}</span>
                                  {apt.health_insurance && <span>OS: {apt.health_insurance}</span>}
                                </div>
                              </div>
                              <ChevronRight size={20} color="var(--primary)" />
                            </div>
                          );
                        })
                      )}
                      {todayAppointments.length === 0 && !loadingToday && (
                        <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1.5rem' }}>
                          No hay turnos pendientes para esta fecha. Podés buscar por nombre arriba o cambiar la fecha.
                        </p>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0.9rem', borderRadius: '10px', background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(14, 165, 233, 0.25)' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary)' }}>
                      Turno seleccionado: {selectedPatient.name} ({formatArDate(selectedPatient.appointment_date)} {formatArTime(selectedPatient.appointment_date)} hs)
                    </span>
                    <button
                      type="button"
                      onClick={() => { setSelectedPatient(null); setAnalyses([{ name: "", subtype: "" }]); }}
                      style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)', background: 'rgba(255,255,255,0.08)', border: '1px solid var(--glass-border)', padding: '0.3rem 0.7rem', borderRadius: '8px', cursor: 'pointer' }}
                    >
                      Cambiar turno
                    </button>
                  </div>
                  <IngresoForm mode={mode} nextReportId={nextReportId} selectedPatient={selectedPatient} editingIngreso={editingIngreso} setSelectedPatient={setSelectedPatient} handleSubmit={handleSubmit} loading={loading} error={error} inputStyle={inputStyle} searchResults={searchResults} searchQuery={searchQuery} setSearchQuery={setSearchQuery} autofillPatient={autofillPatient} onClose={onClose} analyses={analyses} setAnalyses={setAnalyses} />
                </>
              )}
            </div>
          ) : (
            <IngresoForm mode={mode} nextReportId={nextReportId} selectedPatient={selectedPatient} editingIngreso={editingIngreso} setSelectedPatient={setSelectedPatient} handleSubmit={handleSubmit} loading={loading} error={error} inputStyle={inputStyle} searchResults={searchResults} searchQuery={searchQuery} setSearchQuery={setSearchQuery} autofillPatient={autofillPatient} onClose={onClose} analyses={analyses} setAnalyses={setAnalyses} />
          )}
        </div>
      </div>
    </div>
  );
}

function IngresoForm({ mode, nextReportId, selectedPatient, editingIngreso, setSelectedPatient, handleSubmit, loading, error, inputStyle, searchResults, searchQuery, setSearchQuery, autofillPatient, onClose, analyses, setAnalyses }: any) {
  const addAnalysis = () => setAnalyses([...analyses, { name: "", subtype: "" }]);
  const removeAnalysis = (index: number) => setAnalyses(analyses.filter((_: any, i: number) => i !== index));
  const updateAnalysis = (index: number, field: string, value: string) => {
    const n = [...analyses];
    if (field === 'name') {
      const nextSubtype = isAirTestName(value) ? normalizeAirTestName(value) : '';
      n[index] = { ...n[index], name: value, subtype: nextSubtype };
    } else {
      n[index] = { ...n[index], [field]: value };
    }
    setAnalyses(n);
  };

  // src es el ingreso original (para fechas, pagos, etc.)
  // patientSrc es quien provee los datos personales: si el usuario seleccionó otro paciente, usar ese.
  const src = editingIngreso || selectedPatient;
  const patientSrc = selectedPatient || editingIngreso;

  const defaultDate = toArDateInput(src?.appointment_date);
  const [appointmentDate, setAppointmentDate] = useState(defaultDate);

  // Campos de datos del paciente — controlados para que se actualicen al seleccionar otro paciente
  const [patientName, setPatientName] = useState(patientSrc?.name || '');
  const [patientDni, setPatientDni] = useState(patientSrc?.dni || '');
  const [patientPhone, setPatientPhone] = useState(patientSrc?.phone || '');
  const [patientEmail, setPatientEmail] = useState(patientSrc?.email || '');
  const [patientAddress, setPatientAddress] = useState(patientSrc?.address || '');
  const [patientBirthDate, setPatientBirthDate] = useState(toBirthDateInput(patientSrc?.birth_date));
  const [patientInsurance, setPatientInsurance] = useState(patientSrc?.health_insurance || 'Particular');

  // Auto-detección de turnos agendados pendientes cuando se carga por SIN TURNO
  const [pendingMatches, setPendingMatches] = useState<any[]>([]);
  const [linkedAppointment, setLinkedAppointment] = useState<any | null>(null);
  const [skipAutoLink, setSkipAutoLink] = useState(false);
  const latestLookupRef = useRef(0);

  function applyLinkedAppointment(apt: any) {
    setLinkedAppointment(apt);
    setSkipAutoLink(false);
    setAnalyses((prev: { name: string; subtype: string }[]) => {
      if (prev.some(a => a?.name?.trim())) return prev;
      if (Array.isArray(apt.analyses) && apt.analyses.length > 0) {
        return apt.analyses.map((a: any) => ({ name: a.name || '', subtype: a.subtype || '' }));
      }
      return [{ name: apt.analysis_type || '', subtype: apt.aire_test_type || '' }];
    });
    if (!patientName.trim() && apt.name) setPatientName(apt.name);
    if (!patientDni.trim() && apt.dni) setPatientDni(apt.dni);
    if (!patientPhone.trim() && apt.phone) setPatientPhone(apt.phone);
    if (!patientEmail.trim() && apt.email) setPatientEmail(apt.email);
    if (!patientAddress.trim() && apt.address) setPatientAddress(apt.address);
    if (!patientBirthDate && apt.birth_date) setPatientBirthDate(toBirthDateInput(apt.birth_date));
    if (patientInsurance === 'Particular' && apt.health_insurance) setPatientInsurance(apt.health_insurance);
  }

  // Cuando el usuario elige otro paciente desde el buscador, actualizar todos los campos
  const prevPatientIdRef = useRef<any>(patientSrc?.id);
  useEffect(() => {
    if (selectedPatient && selectedPatient.id !== prevPatientIdRef.current) {
      prevPatientIdRef.current = selectedPatient.id;
      setPatientName(selectedPatient.name || '');
      setPatientDni(selectedPatient.dni || '');
      setPatientPhone(selectedPatient.phone || '');
      setPatientEmail(selectedPatient.email || '');
      setPatientAddress(selectedPatient.address || '');
      setPatientBirthDate(toBirthDateInput(selectedPatient.birth_date));
      setPatientInsurance(selectedPatient.health_insurance || 'Particular');
      setLinkedAppointment(null);
      setSkipAutoLink(false);
    }
  }, [selectedPatient]);

  useEffect(() => {
    if (mode !== 'sin_turno' || editingIngreso) {
      setPendingMatches([]);
      setLinkedAppointment(null);
      return;
    }

    const dniTrim = patientDni.trim();
    const nameTrim = patientName.trim();
    const hasLookupSignal = Boolean(selectedPatient?.id || dniTrim.length >= 5 || nameTrim.length >= 3);
    if (!hasLookupSignal) {
      setPendingMatches([]);
      setLinkedAppointment(null);
      return;
    }

    const lookupId = ++latestLookupRef.current;
    const t = setTimeout(async () => {
      const res = await findPendingAppointmentsForPatient({
        patientId: selectedPatient?.patient_id || selectedPatient?.id || null,
        dni: dniTrim || null,
        name: nameTrim || null,
        targetDate: appointmentDate || null,
      });
      if (lookupId !== latestLookupRef.current) return;

      const matches = res.data || [];
      setPendingMatches(matches);

      setLinkedAppointment((currentLinked: any) => {
        if (currentLinked) {
          const refreshed = matches.find((m: any) => m.id === currentLinked.id);
          return refreshed || null;
        }
        return null;
      });

      if (!skipAutoLink) {
        const sameDayMatch = matches.find(
          (m: any) => m.is_same_day && studiesAreCompatibleWithAppointment(analyses, m)
        );
        if (sameDayMatch && !linkedAppointment) {
          applyLinkedAppointment(sameDayMatch);
        }
      }
    }, 280);

    return () => clearTimeout(t);
  }, [mode, editingIngreso, selectedPatient?.id, patientDni, patientName, appointmentDate, skipAutoLink]);

  const [coseguroVal, setCoseguroVal] = useState(src?.coseguro ? String(src.coseguro) : '');
  const [particularVal, setParticularVal] = useState(src?.particular_price ? String(src.particular_price) : '');
  const [coseguroAgregado, setCoseguroAgregado] = useState(src?.coseguro_agregado || false);
  const [facturaInstante, setFacturaInstante] = useState(src?.factura_instante || false);
  const [selectedDocs, setSelectedDocs] = useState<File[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<string>(src?.payment_method || '-');
  const [paymentCombinado, setPaymentCombinado] = useState<boolean>(src?.payment_combined || false);
  const [coseguroMethods, setCoseguroMethods] = useState<string[]>(
    src?.coseguro_payment_method ? src.coseguro_payment_method.split(',').filter(Boolean) : []
  );
  const [particularMethods, setParticularMethods] = useState<string[]>(
    src?.particular_payment_method ? src.particular_payment_method.split(',').filter(Boolean) : []
  );

  const total = (parseFloat(coseguroVal) || 0) + (parseFloat(particularVal) || 0);
  const unlinkedPendingMatches = pendingMatches.filter((m: any) => m.id !== linkedAppointment?.id);

  return (
    <form
      key={`${selectedPatient?.id || 'new'}-${mode}`}
      onSubmit={handleSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
    >
      {editingIngreso && <input type="hidden" name="id" value={editingIngreso.id} />}
      {mode === 'con_turno' && selectedPatient?.id && !editingIngreso && (
        <input type="hidden" name="id" value={selectedPatient.id} />
      )}
      {mode === 'sin_turno' && !editingIngreso && linkedAppointment?.id && (
        <>
          <input type="hidden" name="id" value={linkedAppointment.id} />
          <input type="hidden" name="linked_from_sin_turno" value="true" />
        </>
      )}
      {mode === 'sin_turno' && !editingIngreso && skipAutoLink && (
        <input type="hidden" name="skip_auto_link" value="true" />
      )}
      <input
        type="hidden"
        name="existing_aire_test_type"
        value={linkedAppointment?.aire_test_type || src?.aire_test_type || ''}
      />
      <input type="hidden" name="coseguro_agregado" value={coseguroAgregado ? 'true' : ''} />
      <input type="hidden" name="factura_instante" value={facturaInstante ? 'true' : ''} />
      <input type="hidden" name="payment_combined" value={paymentCombinado ? 'true' : ''} />

      {error && <div style={{ color: 'var(--danger)', padding: '0.75rem', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '8px', fontSize: '0.85rem', border: '1px solid rgba(239, 68, 68, 0.2)' }}>{error}</div>}

      {mode === 'sin_turno' && !editingIngreso && linkedAppointment && (
        <div style={{
          padding: '0.85rem 1rem',
          borderRadius: '12px',
          background: 'rgba(16, 185, 129, 0.1)',
          border: '1px solid rgba(16, 185, 129, 0.35)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
            <CheckCircle2 size={18} color="var(--success)" style={{ flexShrink: 0 }} />
            <div style={{ fontSize: '0.82rem', color: 'var(--text-main)' }}>
              <div style={{ fontWeight: 800, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span>Turno agendado vinculado — se marcará como COMPLETADO al guardar</span>
                {isAireAppointment(linkedAppointment) && (
                  <span style={{ fontSize: '0.68rem', padding: '0.08rem 0.45rem', borderRadius: '999px', background: 'rgba(14, 165, 233, 0.18)', color: 'var(--primary)' }}>
                    Aire
                  </span>
                )}
              </div>
              <div style={{ color: 'var(--text-muted)', marginTop: '0.15rem', fontWeight: 600 }}>
                {formatArDate(linkedAppointment.appointment_date)} {formatArTime(linkedAppointment.appointment_date)} hs — {formatAppointmentAnalysesSummary(linkedAppointment)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setLinkedAppointment(null); setSkipAutoLink(true); }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '0.4rem 0.7rem',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.18)',
              background: 'rgba(255,255,255,0.06)',
              color: 'var(--text-main)',
              cursor: 'pointer',
              flexShrink: 0
            }}
          >
            <Unlink size={14} /> Cargar aparte (no vincular)
          </button>
        </div>
      )}

      {mode === 'sin_turno' && !editingIngreso && !linkedAppointment && unlinkedPendingMatches.length > 0 && (
        <div style={{
          padding: '0.85rem 1rem',
          borderRadius: '12px',
          background: 'rgba(245, 158, 11, 0.08)',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.55rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', fontWeight: 800, color: '#f59e0b' }}>
            <AlertCircle size={16} />
            <span>
              Este paciente tiene {unlinkedPendingMatches.length === 1 ? 'un turno pendiente' : `${unlinkedPendingMatches.length} turnos pendientes`} en agenda:
            </span>
          </div>
          {unlinkedPendingMatches.map((m: any) => (
            <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', paddingTop: '0.35rem', borderTop: '1px dashed rgba(245, 158, 11, 0.25)' }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-main)' }}>
                <strong>{formatArDate(m.appointment_date)} {formatArTime(m.appointment_date)} hs</strong> — {formatAppointmentAnalysesSummary(m)}
                {isAireAppointment(m) && (
                  <span style={{ marginLeft: '0.45rem', fontSize: '0.68rem', fontWeight: 800, padding: '0.08rem 0.45rem', borderRadius: '999px', background: 'rgba(14, 165, 233, 0.16)', color: 'var(--primary)' }}>
                    Aire
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => applyLinkedAppointment(m)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  padding: '0.35rem 0.7rem',
                  borderRadius: '8px',
                  border: '1px solid rgba(14, 165, 233, 0.4)',
                  background: 'rgba(14, 165, 233, 0.14)',
                  color: 'var(--primary)',
                  cursor: 'pointer'
                }}
              >
                <Link2 size={14} /> Vincular a este turno
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
        {/* Patient search */}
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Paciente</label>
          <div style={{ position: 'relative' }}>
            <Search size={18} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }} />
            <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar por nombre o DNI para autocompletar..." style={{ ...inputStyle, paddingLeft: '2.5rem' }} />
            {searchResults.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', borderRadius: '12px', marginTop: '0.5rem', zIndex: 100, boxShadow: '0 10px 25px rgba(0,0,0,0.2)', overflow: 'hidden' }}>
                {searchResults.map((p: any) => (
                  <div key={p.id} onClick={() => autofillPatient(p)} style={{ padding: '0.75rem 1rem', cursor: 'pointer', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between' }} className="hoverable-row">
                    <span>{p.name}</span><span style={{ opacity: 0.5 }}>{p.dni}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Name / DNI */}
        <div style={{ gridColumn: 'span 2', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Nombre Completo</label>
            <input name="name" required value={patientName} onChange={e => setPatientName(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>DNI</label>
            <input name="dni" required value={patientDni} onChange={e => setPatientDni(e.target.value)} style={inputStyle} />
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Nacimiento</label>
          <input name="birth_date" type="date" value={patientBirthDate} onChange={e => setPatientBirthDate(e.target.value)} style={inputStyle} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Teléfono</label>
          <input name="phone" value={patientPhone} onChange={e => setPatientPhone(e.target.value)} style={inputStyle} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Email</label>
          <input name="email" value={patientEmail} onChange={e => setPatientEmail(e.target.value)} style={inputStyle} />
        </div>
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Dirección</label>
          <input name="address" value={patientAddress} onChange={e => setPatientAddress(e.target.value)} style={inputStyle} />
        </div>

        <div style={{ gridColumn: 'span 2', height: '1px', background: 'var(--glass-border)', margin: '0.5rem 0' }} />

        {/* Analyses */}
        <div style={{ gridColumn: 'span 2' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>Tipos de Estudios/Análisis</label>
            <button type="button" onClick={addAnalysis} style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--primary)', background: 'rgba(14, 165, 233, 0.1)', border: 'none', padding: '0.2rem 0.6rem', borderRadius: '4px', cursor: 'pointer' }}>+ AGREGAR ESTUDIO</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {analyses.map((a: any, index: number) => (
              <div key={index} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <TipoAnalisisInput
                    name="analysis_name"
                    required
                    defaultValue={a.name}
                    onChange={(e) => updateAnalysis(index, 'name', e.target.value)}
                    placeholder="Seleccioná o escribí estudio..."
                    style={{ ...inputStyle, background: 'var(--glass-bg)' }}
                  />
                  <input type="hidden" name="aire_test_subtype" value={a.subtype || ''} />
                </div>
                {analyses.length > 1 && (
                  <button type="button" onClick={() => removeAnalysis(index)} style={{ padding: '0.5rem', color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer' }}><X size={16} /></button>
                )}
              </div>
            ))}
          </div>
          <input type="hidden" name="analyses_count" value={analyses.length} />
        </div>

        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Obra Social</label>
          <PatientInsuranceSelector
            patientId={selectedPatient?.patient_id || selectedPatient?.id || linkedAppointment?.patient_id || editingIngreso?.patient_id}
            selectedInsurance={patientInsurance}
            onSelect={(ins) => setPatientInsurance(ins)}
          />
          <HealthInsuranceInput
            key={patientInsurance}
            defaultValue={patientInsurance}
            listId="insurance-list-ingreso"
            style={{ ...inputStyle, background: 'var(--glass-bg)' }}
          />
        </div>

        {/* Dates / Report ID / Professional */}
        <div style={{ gridColumn: 'span 2', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Fecha de Ingreso</label>
            <input name="appointment_date" type="date" value={appointmentDate} onChange={(e) => setAppointmentDate(e.target.value)} required style={inputStyle} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>N° INFORME</label>
            <input name="report_id" key={src?.report_id || nextReportId} defaultValue={src?.report_id || nextReportId} style={inputStyle} placeholder="Ej: 94113" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Fecha de Resultado</label>
            <input name="result_date" type="date" defaultValue={src?.result_date ? new Date(src.result_date).toISOString().split('T')[0] : ''} style={inputStyle} />
          </div>
        </div>

        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Profesional(es)</label>
          <ProfesionalInput name="professional_name" defaultValue={src?.professional_name} style={inputStyle} placeholder="Nombre del médico" />
        </div>

        {/* Payment section */}
        <div style={{ gridColumn: 'span 2', height: '1px', background: 'var(--glass-border)', margin: '0.25rem 0' }} />

        {/* Payment method row + Combinado checkbox */}
        <div style={{ gridColumn: 'span 2', display: 'grid', gridTemplateColumns: '1fr auto', gap: '1rem', alignItems: 'end' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Medio de Pago</label>
            <select
              name="payment_method"
              value={paymentMethod}
              onChange={e => setPaymentMethod(e.target.value)}
              style={{ ...inputStyle, background: 'var(--glass-bg)', color: 'var(--text-main)' }}
            >
              <option value="-">-</option>
              <option value="EFECTIVO">Efectivo</option>
              <option value="TRANSFERENCIA">Transferencia</option>
              <option value="TARJETA">Tarjeta</option>
              <option value="QR">QR</option>
            </select>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', paddingBottom: '0.75rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, color: paymentCombinado ? 'var(--primary)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            <input
              type="checkbox"
              checked={paymentCombinado}
              onChange={e => setPaymentCombinado(e.target.checked)}
              style={{ width: '15px', height: '15px', accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            Combinado con Efectivo
          </label>
        </div>

        {/* Per-field method selectors (visible only when combined) */}
        {paymentCombinado && (
          <>
            <div>
              <PaymentMethodSelector
                label="Tipo de pago — Coseguro"
                selectedMethods={coseguroMethods}
                onChange={setCoseguroMethods}
                inputName="coseguro_payment_method"
              />
            </div>
            <div>
              <PaymentMethodSelector
                label="Tipo de pago — Particular"
                selectedMethods={particularMethods}
                onChange={setParticularMethods}
                inputName="particular_payment_method"
              />
            </div>
          </>
        )}

        {/* Coseguro + Particular + Total */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>Coseguro O.Soc</label>
            <button
              type="button"
              onClick={() => setCoseguroAgregado((v: boolean) => !v)}
              style={{
                padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer',
                border: `1px solid ${coseguroAgregado ? 'var(--success)' : 'var(--glass-border)'}`,
                background: coseguroAgregado ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255,255,255,0.03)',
                color: coseguroAgregado ? 'var(--success)' : 'var(--text-muted)',
              }}
              title="Marcar coseguro como 'Agregado' para seguimiento de pago en Obra Social"
            >
              {coseguroAgregado ? '✓ AGREGADO' : 'AGREGADO'}
            </button>
          </div>
          <input
            name="coseguro"
            type="number"
            step="0.01"
            value={coseguroVal}
            onChange={e => setCoseguroVal(e.target.value)}
            style={inputStyle}
            placeholder="$ 0.00"
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Particular</label>
          <input
            name="particular_price"
            type="number"
            step="0.01"
            value={particularVal}
            onChange={e => setParticularVal(e.target.value)}
            style={inputStyle}
            placeholder="$ 0.00"
          />
        </div>

        {/* Total */}
        <div style={{ gridColumn: 'span 2' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', borderRadius: '8px', background: 'rgba(14, 165, 233, 0.06)', border: '1px solid rgba(14, 165, 233, 0.2)' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL</span>
            <span style={{ fontSize: '1.1rem', fontWeight: 900, color: 'var(--primary)' }}>
              $ {total.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        {/* Observations */}
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>Observaciones / Detalles</label>
          <textarea name="observations" defaultValue={src?.observations} style={{ ...inputStyle, minHeight: '80px', resize: 'vertical' }} placeholder="Algún detalle adicional sobre el paciente o el estudio..." />
        </div>

        {/* Factura al instante */}
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{
            display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.85rem 1rem',
            borderRadius: '10px', cursor: 'pointer',
            border: `1px solid ${facturaInstante ? 'var(--primary)' : 'var(--glass-border)'}`,
            background: facturaInstante ? 'rgba(14, 165, 233, 0.07)' : 'transparent',
            transition: 'all 0.15s'
          }}>
            <input
              type="checkbox"
              checked={facturaInstante}
              onChange={e => setFacturaInstante(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            <div>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>Factura al instante</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Registra este ingreso en el módulo de Cobranzas para facturación inmediata</div>
            </div>
          </label>
        </div>

        {/* Documentation */}
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-main)' }}>
            Documentación Médica (Podés seleccionar varios)
          </label>
          <div
            onClick={() => document.getElementById('file-upload')?.click()}
            style={{ border: '2px dashed var(--primary)', borderRadius: '16px', padding: '2rem', textAlign: 'center', background: 'rgba(14, 165, 233, 0.02)', cursor: 'pointer', transition: 'all 0.2s' }}
            onMouseOver={(e) => e.currentTarget.style.background = 'rgba(14, 165, 233, 0.08)'}
            onMouseOut={(e) => e.currentTarget.style.background = 'rgba(14, 165, 233, 0.02)'}
          >
            {selectedDocs.length > 0 ? (
              <div style={{ padding: '1rem', background: 'var(--table-sticky-bg)', borderRadius: '12px', border: '1px solid var(--glass-border)', textAlign: 'left' }}>
                <div style={{ fontWeight: 800, fontSize: '0.9rem', marginBottom: '0.5rem', color: 'var(--text-main)' }}>Archivos seleccionados ({selectedDocs.length}):</div>
                <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.85rem', color: 'var(--primary)' }}>
                  {selectedDocs.map((f, i) => <li key={i}>{f.name}</li>)}
                </ul>
                <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>(Haz clic para cambiar la selección)</div>
              </div>
            ) : (
              <>
                <div style={{ marginBottom: '1rem', color: 'var(--primary)' }}>
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M12 12v9"/><path d="m16 16-4-4-4 4"/></svg>
                </div>
                <div style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '0.25rem', color: 'var(--text-main)' }}>Subir Pedidos Médicos</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600 }}>Hacé clic aquí para seleccionar uno o varios archivos (PDF/Imagen)</div>
              </>
            )}
            <input 
              id="file-upload" 
              name="document" 
              type="file" 
              multiple 
              accept="image/*,application/pdf" 
              style={{ display: 'none' }} 
              onChange={(e) => {
                if (e.target.files) {
                  setSelectedDocs(Array.from(e.target.files));
                }
              }}
            />
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
        <button type="button" onClick={onClose} style={{ flex: 1, padding: '1rem', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', color: 'var(--text-main)', border: '1px solid var(--glass-border)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
        <button type="submit" disabled={loading} className="btn-primary" style={{ flex: 1, padding: '1rem', borderRadius: '12px', fontWeight: 700 }}>
          {loading ? 'Cargando...' : 'Confirmar Ingreso'}
        </button>
      </div>
    </form>
  );
}
