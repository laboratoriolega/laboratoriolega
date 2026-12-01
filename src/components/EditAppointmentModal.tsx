"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { deleteDocument, updateAppointment, deleteAppointment } from "@/actions/appointments";
import { getTiposAnalisis } from "@/actions/listados";
import { X, Calendar, Edit, Loader2, Info, CloudUpload, Trash2, Plus } from "lucide-react";
import HealthInsuranceInput from "./HealthInsuranceInput";
import TipoAnalisisInput from "./TipoAnalisisInput";
import { format } from "date-fns";
import { compressImage } from "@/lib/compression";
import Portal from "./Portal";
import PatientInsuranceSelector from "./PatientInsuranceSelector";
import { isAirTestName, isPabAnalysisName, normalizeAirTestName } from "@/lib/aires";

const DEFAULT_PAB_OPTIONS = [
  "CURVAS PAB",
  "EXTRACCION PAB",
  "CURVAS PAB - ARGININA",
  "CURVAS PAB - CLONIDINA"
];

export default function EditAppointmentModal({ isOpen, onClose, ap, isAires, isPab }: { isOpen: boolean, onClose: () => void, ap: any, isAires?: boolean, isPab?: boolean }) {
  const [loading, setLoading] = useState(false);
  const [analysisType, setAnalysisType] = useState("");
  const [analyses, setAnalyses] = useState<{ analysis_name: string, aire_test_subtype?: string, is_aire?: boolean }[]>([{ analysis_name: '', aire_test_subtype: '', is_aire: true }]);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [insuranceValue, setInsuranceValue] = useState("");
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [pabOptions, setPabOptions] = useState<string[]>(DEFAULT_PAB_OPTIONS);
  const router = useRouter();

  useEffect(() => {
    if (isPab) {
      getTiposAnalisis().then(res => {
        if (res?.data) {
          const fromCatalog = res.data
            .filter((t: any) => t.activo && t.nombre && t.nombre.toUpperCase().includes('PAB'))
            .map((t: any) => t.nombre.toUpperCase().trim());
          const combined = Array.from(new Set([...DEFAULT_PAB_OPTIONS, ...fromCatalog]))
            .filter(name => name !== 'CURVA' && name !== 'EXTRACCIÓN - ENDOCRINOLOGÍA' && name !== 'EXTRACCION - ENDOCRINOLOGIA');
          setPabOptions(combined);
        }
      });
    }
  }, [isPab]);

  useEffect(() => {
    if (ap) {
      setAnalysisType(ap.analysis_type || "");
      setInsuranceValue(ap.health_insurance || "");
      const rawList = (ap.analyses && ap.analyses.length > 0)
        ? ap.analyses.map((a: any) => ({
            analysis_name: a.name || '',
            aire_test_subtype: a.subtype || '',
          }))
        : [{
            analysis_name: ap.analysis_type || '',
            aire_test_subtype: ap.aire_test_type || '',
          }];

      const finalRaw = rawList.length > 0
        ? rawList
        : [{ analysis_name: ap.analysis_type || '', aire_test_subtype: ap.aire_test_type || '' }];

      const hasKnownAire = finalRaw.some((item: any) =>
        isAirTestName(item.analysis_name) || isAirTestName(item.aire_test_subtype)
      );
      const apAireNorm = normalizeAirTestName(ap.aire_test_type);

      const list = finalRaw.map((item: any) => ({
        ...item,
        is_aire: Boolean(
          isAirTestName(item.analysis_name) ||
          isAirTestName(item.aire_test_subtype) ||
          (isAires && !isPabAnalysisName(item.analysis_name) && (
            Boolean(item.aire_test_subtype?.trim()) ||
            (apAireNorm !== '' && normalizeAirTestName(item.analysis_name) === apAireNorm) ||
            (!hasKnownAire && finalRaw.length === 1)
          ))
        ),
      }));

      setAnalyses(list);
      setSelectedFiles([]); // Reset new files when opening a different appointment
      setIsRescheduling(false);
    }
  }, [ap, isAires]);

  if (!isOpen || !ap) return null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const formData = new FormData(e.currentTarget);
    formData.append("id", ap.id);

    // Normalize Date to ISO with Offset
    const rawDate = formData.get("appointment_date") as string;
    if (rawDate) {
      const formattedDate = format(new Date(rawDate), "yyyy-MM-dd'T'HH:mm:ssxxx");
      formData.set("appointment_date", formattedDate);
    }

    // Clean default "document" entry
    formData.delete("document");

    // Process and Append all NEW selected files
    try {
      for (const file of selectedFiles) {
        if (file.type.startsWith("image/")) {
          const compressedBlob = await compressImage(file);
          formData.append("document", compressedBlob, file.name);
        } else {
          formData.append("document", file);
        }
      }

      const res = await updateAppointment(formData);
      if (res?.error) {
        alert(res.error);
      } else {
        setSelectedFiles([]);
        onClose();
        router.refresh();
      }
    } catch (err: any) {
      alert(err.message || "Error al actualizar el turno.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteDoc(docId: number) {
    if (!confirm("¿Borrar este archivo?")) return;
    try {
      const res = await deleteDocument(docId);
      if (res.success) {
        // We could also filter it out locally if we had a local docs state, 
        // but router.refresh() + getAppointments again will work.
        router.refresh();
      } else {
        alert(res.error);
      }
    } catch (e) {
      alert("Error eliminando archivo");
    }
  }

  async function handleDelete() {
    if (!confirm(`¿Estás seguro de que deseas eliminar el turno de ${ap.name}? Esta acción no se puede deshacer.`)) return;
    setLoading(true);
    try {
      const res = await deleteAppointment(ap.id);
      if (res.success) {
        onClose();
        router.refresh();
      } else {
        alert(res.error);
        setLoading(false);
      }
    } catch (err: any) {
      alert(err.message || "Error al eliminar el turno.");
      setLoading(false);
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setSelectedFiles(prev => [...prev, ...Array.from(e.target.files!)]);
    }
  };

  const removeSelectedFile = (index: number) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const inputStyle = {
    width: "100%",
    padding: "0.5rem 0.7rem",
    borderRadius: "8px",
    border: "1px solid var(--glass-border)",
    background: "rgba(0,0,0,0.1)",
    fontSize: "0.85rem",
    color: "var(--text-main)",
    outline: "none"
  };

  const labelStyle = {
    display: "block",
    marginBottom: "0.15rem",
    fontSize: "0.75rem",
    fontWeight: 700,
    color: "var(--text-muted)"
  };

  return (
    <Portal>
      <div style={{
      position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
      background: "rgba(15, 23, 42, 0.4)", backdropFilter: "blur(8px)",
      display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100,
      padding: "1rem"
    }}>
      <style>{`
        @media (max-width: 640px) {
          .modal-grid-2 {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
      <div className="glass-panel" style={{
        background: "var(--glass-bg)", width: "100%", maxWidth: "500px",
        maxHeight: "90vh",
        borderRadius: "16px", boxShadow: "var(--glass-shadow)",
        overflow: "hidden", border: "1px solid var(--glass-border)",
        display: "flex", flexDirection: "column"
      }}>
        <div style={{ padding: "1.25rem 1.5rem", borderBottom: "1px solid var(--glass-border)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--bg-gradient-end)" }}>
          <h3 style={{ fontSize: "1.1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem", margin: 0, color: "var(--text-main)" }}>
            <Edit size={18} color="var(--primary)" /> Modificar Turno
          </h3>
          <button onClick={onClose} style={{ color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer" }}><X size={20} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.8rem", overflowY: "auto" }}>
          <input type="hidden" name="aire_context" value={isAires ? "true" : "false"} />
          <div>
            <label style={labelStyle}>Paciente (Informativo)</label>
            <p style={{ margin: 0, fontWeight: 700, fontSize: "1rem" }}>{ap.name}</p>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-muted)" }}>DNI: {ap.dni}</p>
          </div>
          <div>
            <label style={labelStyle}>Obra Social</label>
            <PatientInsuranceSelector
              patientId={ap.patient_id}
              selectedInsurance={insuranceValue}
              onSelect={(ins) => setInsuranceValue(ins)}
            />
            <HealthInsuranceInput
              key={insuranceValue}
              defaultValue={insuranceValue}
              listId="insurance-list-editapt"
              className="input-field"
              style={inputStyle}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label style={{...labelStyle, marginBottom: 0}}>Fecha y Hora</label>
              <button 
                type="button"
                onClick={() => setIsRescheduling(!isRescheduling)}
                style={{ padding: "0.25rem 0.6rem", fontSize: "0.7rem", background: isRescheduling ? "transparent" : "var(--primary)", color: isRescheduling ? "var(--primary)" : "white", border: "1px solid var(--primary)", borderRadius: "6px", cursor: "pointer", fontWeight: 700, transition: "all 0.2s" }}
              >
                {isRescheduling ? "Cancelar Reprogramación" : "Reprogramar"}
              </button>
            </div>
            
            {!isRescheduling ? (
              <input 
                required 
                name="appointment_date" 
                type="datetime-local" 
                defaultValue={ap.appointment_date ? format(new Date(ap.appointment_date), "yyyy-MM-dd'T'HH:mm") : ""}
                className="input-field"
                style={inputStyle}
              />
            ) : (
              <div style={{ background: "rgba(14, 165, 233, 0.05)", padding: "1rem", borderRadius: "10px", border: "1px solid rgba(14, 165, 233, 0.3)", display: "flex", flexDirection: "column", gap: "0.8rem", animation: 'fadeIn 0.3s ease' }}>
                <div>
                  <label style={{...labelStyle, color: "var(--primary)"}}>Nueva Fecha y Hora</label>
                  <input 
                    required 
                    name="appointment_date" 
                    type="datetime-local" 
                    defaultValue={ap.appointment_date ? format(new Date(ap.appointment_date), "yyyy-MM-dd'T'HH:mm") : ""}
                    className="input-field"
                    style={{...inputStyle, borderColor: "rgba(14, 165, 233, 0.4)", background: "var(--glass-bg)"}}
                  />
                </div>
                <div>
                  <label style={{...labelStyle, color: "var(--primary)"}}>Motivo de Reprogramación</label>
                  <input 
                    required
                    name="reschedule_reason" 
                    type="text" 
                    placeholder="Ej: A pedido del paciente..."
                    className="input-field"
                    style={{...inputStyle, borderColor: "rgba(14, 165, 233, 0.4)", background: "var(--glass-bg)"}}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Multi-Analysis Selection */}
          <div style={{ background: 'rgba(0,0,0,0.05)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>Estudios / Análisis</label>
              {!isAires && (
                <button 
                  type="button" 
                  onClick={() => setAnalyses(prev => [...prev, { analysis_name: isPab ? (pabOptions[0] || 'CURVAS PAB') : '', aire_test_subtype: '', is_aire: false }])}
                  style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  <Plus size={12} /> AGREGAR
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {(() => {
                const visibleCount = isAires
                  ? analyses.filter(a => a.is_aire !== false).length
                  : analyses.length;

                return analyses.map((ana, realIndex) => {
                  // In Aires mode, keep non-aire studies in place as hidden inputs to preserve array order
                  if (isAires && ana.is_aire === false) {
                    return (
                      <div key={`hidden-${realIndex}`}>
                        <input type="hidden" name="analysis_name" value={ana.analysis_name} />
                        <input type="hidden" name="aire_test_subtype" value={ana.aire_test_subtype || ''} />
                      </div>
                    );
                  }

                  return (
                    <div key={realIndex} style={{ display: 'flex', gap: '0.5rem', animation: 'fadeIn 0.2s ease' }}>
                      <input type="hidden" name="aire_test_subtype" value={ana.aire_test_subtype || ''} />
                      <div style={{ flex: 1 }}>
                        {isPab ? (
                          <select
                            name="analysis_name"
                            value={ana.analysis_name}
                            onChange={(e) => {
                              const newAnalyses = [...analyses];
                              newAnalyses[realIndex] = { ...newAnalyses[realIndex], analysis_name: e.target.value };
                              setAnalyses(newAnalyses);
                            }}
                            className="input-field"
                            style={inputStyle}
                            required
                          >
                            <option value="">Seleccionar...</option>
                            {pabOptions.map(opt => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                            {ana.analysis_name && !pabOptions.includes(ana.analysis_name) && (
                              <option value={ana.analysis_name}>{ana.analysis_name}</option>
                            )}
                          </select>
                        ) : (
                          <TipoAnalisisInput
                            name="analysis_name"
                            defaultValue={ana.analysis_name}
                            onChange={(e) => {
                              const newVal = e.target.value;
                              const newAnalyses = [...analyses];
                              const current = newAnalyses[realIndex];
                              const nextSubtype = (isAires || isAirTestName(newVal))
                                ? newVal
                                : (current.aire_test_subtype && !isAirTestName(newVal) ? '' : current.aire_test_subtype);
                              newAnalyses[realIndex] = {
                                ...current,
                                analysis_name: newVal,
                                aire_test_subtype: nextSubtype,
                              };
                              setAnalyses(newAnalyses);
                            }}
                            placeholder="Ej: SIBO, Rutina..."
                            className="input-field"
                            style={inputStyle}
                            required
                          />
                        )}
                      </div>
                      {(!isAires && visibleCount > 1) && (
                        <button 
                          type="button" 
                          onClick={() => setAnalyses(analyses.filter((_, idx) => idx !== realIndex))}
                          style={{ padding: '0.5rem', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--danger)', border: 'none', borderRadius: '8px', cursor: 'pointer' }}
                          title="Eliminar análisis"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
            <input type="hidden" name="analyses_count" value={analyses.length} />
          </div>

          {ap.is_domicilio && (
            <div style={{ animation: 'fadeIn 0.3s ease' }}>
              <label style={labelStyle}>Dirección Domicilio</label>
              <input 
                name="domicilio_address" 
                type="text" 
                defaultValue={ap.domicilio_address || ""}
                placeholder="Calle, Número, Localidad..."
                className="input-field" 
                style={inputStyle}
                required
              />
              <input type="hidden" name="is_domicilio" value="true" />
            </div>
          )}

          <div>
            <label style={labelStyle}>Observaciones</label>
            <textarea name="observations" defaultValue={ap.observations || ""} className="input-field" style={{...inputStyle, resize: 'vertical'}} rows={3} />
          </div>

          <div>
            <label style={labelStyle}>Documentación Médica</label>
            
            {/* Current Documents */}
            {ap.documents && ap.documents.length > 0 && (
              <div style={{ marginBottom: "1rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <p style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)", margin: 0 }}>Archivos actuales:</p>
                {ap.documents.map((doc: any) => (
                  <div key={doc.id} style={{ 
                    display: "flex", alignItems: "center", justifyContent: "space-between", 
                    padding: "0.5rem 0.75rem", background: "rgba(0,0,0,0.05)", borderRadius: "8px",
                    border: "1px solid var(--glass-border)"
                  }}>
                     <a href={`/api/doc/file/${doc.id}`} target="_blank" style={{ fontSize: "0.8rem", color: "var(--primary)", textDecoration: "none", fontWeight: 600, maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {doc.filename || "Ver archivo"}
                    </a>
                    <button type="button" onClick={() => handleDeleteDoc(doc.id)} style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer" }}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Upload New Files */}
            <div style={{ 
              position: "relative",
              border: "2px dashed var(--primary)", 
              borderRadius: "12px", 
              background: "rgba(14, 165, 233, 0.05)",
              padding: "1.5rem 1rem",
              textAlign: "center",
              cursor: "pointer",
              transition: "all 0.2s ease"
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = "rgba(14, 165, 233, 0.1)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "rgba(14, 165, 233, 0.05)"}
            >
              <CloudUpload size={24} color="var(--primary)" style={{ margin: "0 auto 0.4rem auto" }} />
              <p style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--text-main)", margin: 0 }}>
                {selectedFiles.length > 0 ? `${selectedFiles.length} nuevos seleccionados` : "Agregar más documentos"}
              </p>
              <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0.2rem 0 0 0" }}>
                Hacé clic aquí para elegir uno o varios (PDF/Imagen)
              </p>
              <input 
                name="document" 
                type="file" 
                multiple
                accept="image/*,.pdf" 
                onChange={handleFileChange}
                style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer" }} 
              />
            </div>

            {/* List of NEW files */}
            {selectedFiles.length > 0 && (
              <div style={{ marginTop: "0.5rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                {selectedFiles.map((f, i) => (
                  <div key={i} style={{ 
                    display: "flex", alignItems: "center", justifyContent: "space-between", 
                    padding: "0.4rem 0.6rem", background: "var(--glass-bg)", borderRadius: "6px",
                    border: "1px solid var(--glass-border)", fontSize: "0.75rem"
                  }}>
                    <span style={{ maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {f.name}
                    </span>
                    <button type="button" onClick={() => removeSelectedFile(i)} style={{ color: "var(--danger)", background: "none", border: "none", cursor: "pointer" }}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>


          <div style={{ marginTop: "1rem", display: "flex", gap: "0.75rem" }}>
            <button 
              type="button" 
              onClick={handleDelete} 
              disabled={loading}
              style={{ 
                padding: "0.75rem", background: "none", color: "var(--danger)", 
                borderRadius: "8px", border: "1px solid rgba(239, 68, 68, 0.2)", 
                cursor: loading ? "wait" : "pointer", fontWeight: 600, fontSize: "0.9rem",
                display: "flex", alignItems: "center", gap: "0.5rem", transition: "all 0.2s"
              }}
              onMouseEnter={(e) => { if(!loading) e.currentTarget.style.background = "rgba(239, 68, 68, 0.05)" }}
              onMouseLeave={(e) => { if(!loading) e.currentTarget.style.background = "none" }}
            >
              <Trash2 size={18} /> Borrar Turno
            </button>
            <div style={{ flex: 1 }} />
            <button type="button" onClick={onClose} style={{ padding: "0.75rem 1.5rem", background: "#f1f5f9", borderRadius: "8px", border: "none", cursor: "pointer", fontWeight: 600, color: "#475569" }}>Cerrar</button>
            <button type="submit" disabled={loading} style={{ padding: "0.75rem 1.5rem", background: "var(--primary)", color: "white", borderRadius: "8px", border: "none", cursor: "pointer", fontWeight: 600 }}>
              {loading ? <Loader2 className="animate-spin" /> : "Guardar Cambios"}
            </button>
          </div>
        </form>
      </div>
    </div>
    </Portal>
  );
}
