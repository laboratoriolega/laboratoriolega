"use client";

import { useState, useEffect, useMemo } from "react";
import { getPrestacionesBySheet, updatePrestacion, addPrestacion, deletePrestacion, reorderPrestaciones } from "@/actions/prestaciones";
import { Search, Plus, Save, Trash2, Edit2, Loader2, FileSpreadsheet, Settings, ChevronDown, ChevronRight, X, GripVertical, Palette, Info } from "lucide-react";
import { PrestacionesIcon } from "./icons/PrestacionesIcon";
import CreateSectionModal from "./CreateSectionModal";
import { evaluateGrid, evaluateFormula, parseNumberValue, indexToCol } from "@/lib/formulas";

// Sub-pestañas dentro de la pestaña "Cotizador"
const COTIZADOR_SUBTABS = [
  { label: 'Cotizador', sheet: 'Cotizador' },
  { label: 'Convenios Particulares', sheet: 'Convenios Particulares' },
];

export default function PrestacionesDashboard({ initialSheets }: { initialSheets: string[] }) {
  const [activeMainTab, setActiveMainTab] = useState<'general' | 'federacion_pami' | 'cotizador'>('general');
  const [activeCotizadorSubTab, setActiveCotizadorSubTab] = useState<string>('Cotizador');

  // La sheet activa se deriva de las pestañas
  const activeSheet: string = activeMainTab === 'general' ? 'Delgado' : activeMainTab === 'federacion_pami' ? 'Federacion-PAMI' : activeCotizadorSubTab;

  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [editData, setEditData] = useState<any>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [draggedRowId, setDraggedRowId] = useState<number | null>(null);
  const [dragOverRowId, setDragOverRowId] = useState<number | null>(null);

  // Datos precargados de los 3 sub-tabs para búsqueda cruzada
  const [cotizadorDataMap, setCotizadorDataMap] = useState<{[sheet: string]: any[]}>({});
  const [loadingCotizadorAll, setLoadingCotizadorAll] = useState(false);

  const isExcelSheet = activeSheet === 'Delgado' || activeSheet === 'Cotizador' || activeSheet === 'Federacion-PAMI';

  const isStructuredSheet = useMemo(() => {
    if (isExcelSheet || activeSheet === 'Convenios Particulares') return true;
    return data.some(r => {
      try {
        const rd = typeof r.row_data === 'string' ? JSON.parse(r.row_data) : r.row_data;
        return rd && (rd["meta_part"] || rd["__SECTION_PART__"]);
      } catch { return false; }
    });
  }, [data, activeSheet, isExcelSheet]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingSectionData, setEditingSectionData] = useState<any>(null);
  const [expandedMonths, setExpandedMonths] = useState<{[key: string]: boolean}>({});
  const [isMonthModalOpen, setIsMonthModalOpen] = useState(false);
  const [newMonthTitle, setNewMonthTitle] = useState("");
  const [newMonthNote, setNewMonthNote] = useState("");
  const [editingMonthId, setEditingMonthId] = useState<number | null>(null);
  const [designModeSectionId, setDesignModeSectionId] = useState<number | null>(null);
  const [designData, setDesignData] = useState<any>(null);

  // Cargar datos del sub-tab activo
  useEffect(() => {
    if (activeSheet) {
      setEditingRow(null);
      setEditData(null);
      loadSheetData(activeSheet);
    }
  }, [activeSheet]);

  // Cuando el usuario entra a Cotizador, precargar los 3 sub-sheets para búsqueda cruzada
  useEffect(() => {
    if (activeMainTab === 'cotizador' && Object.keys(cotizadorDataMap).length === 0) {
      loadAllCotizadorData();
    }
  }, [activeMainTab]);

  const loadAllCotizadorData = async () => {
    setLoadingCotizadorAll(true);
    const subSheets = COTIZADOR_SUBTABS.map(s => s.sheet);
    const results = await Promise.all(subSheets.map(s => getPrestacionesBySheet(s)));
    const dataMap: {[key: string]: any[]} = {};
    subSheets.forEach((s, i) => {
      if (results[i].success && results[i].data) {
        dataMap[s] = (results[i].data as any[]).map((r: any) => ({
          ...r,
          row_data: typeof r.row_data === 'string' ? JSON.parse(r.row_data) : r.row_data
        }));
      }
    });
    setCotizadorDataMap(dataMap);
    setLoadingCotizadorAll(false);
  };

  const loadSheetData = async (sheetName: string) => {
    setLoading(true);
    const res = await getPrestacionesBySheet(sheetName);
    if (res.success && res.data) {
      const parsedData = res.data.map((r: any) => ({
        ...r,
        row_data: typeof r.row_data === 'string' ? JSON.parse(r.row_data) : r.row_data
      }));
      setData(parsedData);
    }
    setLoading(false);
  };

  const columns = useMemo(() => {
    if (data.length === 0) return [];
    const keys = new Set<string>();
    data.forEach(row => {
      Object.keys(row.row_data).forEach(k => {
        if (k !== 'id' && k !== 'sheet_name' && k !== 'meta_part' && k !== '__row_color' && k !== '__SECTION_PART__' && !k.startsWith('__cell_color_')) {
          keys.add(k);
        }
      });
    });
    return Array.from(keys).sort((a, b) => {
      if (a === "__EMPTY") return -1;
      if (b === "__EMPTY") return 1;
      const numA = parseInt(a.replace("__EMPTY_", "")) || 0;
      const numB = parseInt(b.replace("__EMPTY_", "")) || 0;
      return numA - numB;
    });
  }, [data]);

  const evaluatedData = useMemo(() => {
    if (!data || data.length === 0) return [];
    return evaluateGrid({ rows: data, columns });
  }, [data, columns]);


  const filteredData = useMemo(() => {
    if (!search) return data;
    const lowerSearch = search.toLowerCase();
    return data.filter(row => {
      return Object.values(row.row_data).some(val =>
        String(val).toLowerCase().includes(lowerSearch)
      );
    });
  }, [data, search]);

  const recalculateRow = (rowData: any, sheet: string) => {
    const updated = { ...rowData };
    const sheetTrim = sheet.trim().toUpperCase();
    if (sheetTrim === 'O. SOCIALES' && updated['NBU'] && updated['COSTO DERIVACION']) {
      const g = parseFloat(updated['NBU']) || 0;
      const c = parseFloat(updated['COSTO DERIVACION']) || 0;
      updated['COBERTURA OBRA SOCIAL '] = g - c;
    }
    if (updated['Importe'] && !updated['ACTUALIZADO']) {
      updated['ACTUALIZADO'] = (parseFloat(updated['Importe']) || 0) * 1.3;
    }
    if (updated['Costo Interno '] && updated['Derivación'] && updated['Envío']) {
      const ci = parseFloat(updated['Costo Interno ']) || 0;
      const d = parseFloat(updated['Derivación']) || 0;
      const e = parseFloat(updated['Envío']) || 0;
      updated['Costo Total'] = ci + d + e;
    }
    return updated;
  };

  
  const handleDragStart = (e: any, id: number) => {
    e.dataTransfer.setData("text/plain", id.toString());
    e.dataTransfer.effectAllowed = "move";
    setDraggedRowId(id);
  };

  const handleDragOver = (e: any, id: number) => {
    e.preventDefault();
    if (draggedRowId !== id) setDragOverRowId(id);
  };

  const handleDrop = async (e: any, targetId: number) => {
    e.preventDefault();
    setDragOverRowId(null);
    setDraggedRowId(null);
    
    const sourceId = Number(e.dataTransfer.getData("text/plain"));
    if (!sourceId || sourceId === targetId) return;

    const newData = [...data];
    const sourceIndex = newData.findIndex(r => r.id === sourceId);
    const targetIndex = newData.findIndex(r => r.id === targetId);
    
    if (sourceIndex === -1 || targetIndex === -1) return;
    
    const [draggedRow] = newData.splice(sourceIndex, 1);
    newData.splice(targetIndex, 0, draggedRow);
    
    const updates = newData.map((r, i) => ({ id: r.id, row_index: i }));
    setData(newData);
    await reorderPrestaciones(updates);
  };

  const handleEdit = (row: any) => {
    setEditingRow(row.id);
    setEditData({ ...(row._raw_formulas || row.row_data) });
  };

  const handleValueChange = (col: string, val: string) => {
    let newEditData = { ...editData, [col]: val };
    newEditData = recalculateRow(newEditData, activeSheet);
    setEditData(newEditData);
  };

  const handleSave = async (id: number) => {
    setIsSaving(true);
    const res = await updatePrestacion(id, editData);
    if (res.success) {
      setData(prev => prev.map(r => r.id === id ? { ...r, row_data: editData } : r));
      setEditingRow(null);
    } else {
      alert("Error al guardar: " + res.error);
    }
    setIsSaving(false);
  };

  const handleAddRow = async (customSheet?: string, customRow?: any, afterId?: number) => {
    const sheet = customSheet || activeSheet;
    if (!sheet) return;
    const rowToSave = customRow || columns.reduce((acc: any, col) => ({ ...acc, [col]: "" }), {});

    setIsSaving(true);
    const res = await addPrestacion(sheet, rowToSave, afterId);
    if (res.success) {
      const freshRes = await getPrestacionesBySheet(sheet);
      if (freshRes.success) {
        setData(freshRes.data || []);
        const newId = res.data.id;
        setEditingRow(newId);
        setEditData({ ...res.data.row_data });
      }
    } else {
      alert("Error al agregar fila");
    }
    setIsSaving(false);
  };

  
  const handleHeaderColorChange = async (headerId: number, colKey: string, color: string) => {
    const headerRow = data.find(r => r.id === headerId);
    if (!headerRow) return;
    const newRowData = { ...headerRow.row_data };
    if (color === "#ffffff") {
      delete newRowData[`__cell_color_${colKey}`];
    } else {
      newRowData[`__cell_color_${colKey}`] = color;
    }
    
    const newData = [...data];
    const idx = newData.findIndex(r => r.id === headerId);
    newData[idx] = { ...newData[idx], row_data: newRowData };
    setData(newData);
    
    await updatePrestacion(headerId, newRowData);
  };

  const handleTableStructureSubmit = async (title: string, subtitle: string, note: string, columnsWithTypes: Array<{ name: string, type: string }>) => {
    setIsSaving(true);
    try {
      const mainKey = "__EMPTY";

      if (modalMode === "edit" && editingSectionData) {
        const { structuralIds, rows: sectionRows } = editingSectionData;

        // 1. Update Title
        if (structuralIds.title) await updatePrestacion(structuralIds.title, { [mainKey]: title, "meta_part": "TITLE" });

        // 2. Subtitle
        if (structuralIds.subtitle) {
          await updatePrestacion(structuralIds.subtitle, { [mainKey]: subtitle, "meta_part": "SUBTITLE" });
        } else if (subtitle) {
          await addPrestacion(activeSheet, { [mainKey]: subtitle, "meta_part": "SUBTITLE" }, structuralIds.title);
        }

        // 3. Metadata and Headers (Migration logic)
        let metaRow: any = { [mainKey]: "__METADATA__", "meta_part": "METADATA" };
        if (structuralIds.metadata) {
          const existingMetaRow = data.find(r => r.id === structuralIds.metadata);
          if (existingMetaRow) metaRow = { ...existingMetaRow.row_data };
        }
        
        const headerLabels: any = { [mainKey]: "Prestaciones", "meta_part": "HEADER" };

        columnsWithTypes.forEach((col, i) => {
          const ek = i === 0 ? "__EMPTY" : `__EMPTY_${i}`;
          if (!isExcelSheet) {
            metaRow[ek] = col.type;
          }
          headerLabels[ek] = col.name;
        });

        // FORCE internal metadata IDs if they were missing or heuristic
        if (structuralIds.metadata) {
          await updatePrestacion(structuralIds.metadata, metaRow);
        } else {
          const m = await addPrestacion(activeSheet, metaRow, structuralIds.subtitle || structuralIds.title);
          structuralIds.metadata = m.data.id;
        }

        if (structuralIds.header) {
          await updatePrestacion(structuralIds.header, headerLabels);
        } else {
          await addPrestacion(activeSheet, headerLabels, structuralIds.metadata);
        }

        // 4. Note
        if (structuralIds.note) {
          await updatePrestacion(structuralIds.note, { [mainKey]: note, "meta_part": "NOTE" });
        } else if (note) {
          await addPrestacion(activeSheet, { [mainKey]: note, "meta_part": "NOTE" }, structuralIds.header || structuralIds.title);
        }

        // 5. Data Migration (Reordering)
        const oldLabelsMap = editingSectionData.labels;
        const newCols = columnsWithTypes;

        // Only migrate if we have rows
        if (sectionRows.length > 0) {
          for (const dr of sectionRows) {
            const rawDbRow = dr._raw_formulas || dr.row_data;
            const newRowData = { ...rawDbRow };
            newCols.forEach((col, newIdx) => {
              const newKey = newIdx === 0 ? "__EMPTY" : `__EMPTY_${newIdx}`;
              const oldKey = Object.keys(oldLabelsMap).find(k => oldLabelsMap[k] === col.name);
              if (oldKey && oldKey !== newKey) {
                newRowData[newKey] = rawDbRow[oldKey];
              }
            });
            await updatePrestacion(dr.id, newRowData);
          }
        }
      } else {
        const titleRow = await addPrestacion(activeSheet, { [mainKey]: title, "meta_part": "TITLE" });
        if (subtitle) await addPrestacion(activeSheet, { [mainKey]: subtitle, "meta_part": "SUBTITLE" }, titleRow.data.id);
        const metaRow: any = { [mainKey]: "__METADATA__", "meta_part": "METADATA" };
        columnsWithTypes.forEach((col, i) => { const ek = i === 0 ? "__EMPTY" : `__EMPTY_${i}`; metaRow[ek] = col.type; });
        const mres = await addPrestacion(activeSheet, metaRow, titleRow.data.id);
        const headerLabels: any = { [mainKey]: "Prestaciones", "meta_part": "HEADER" };
        columnsWithTypes.forEach((col, i) => { const ek = i === 0 ? "__EMPTY" : `__EMPTY_${i}`; headerLabels[ek] = col.name; });
        const hres = await addPrestacion(activeSheet, headerLabels, mres.data.id);
        if (note) await addPrestacion(activeSheet, { [mainKey]: note, "meta_part": "NOTE" }, hres.data.id);
        await addPrestacion(activeSheet, { [mainKey]: "Nueva Prestación...", "meta_part": "DATA" }, hres.data.id);
      }
      loadSheetData(activeSheet);
    } catch (e) {
      console.error(e);
      alert("Error al guardar cambios estructurales");
    }
    setModalMode("create");
    setEditingSectionData(null);
    setIsSaving(false);
  };

  const handleDelete = async (id: number) => {
    if (!confirm("¿Estás seguro de eliminar esta fila?")) return;
    const res = await deletePrestacion(id);
    if (res.success) {
      setData(prev => prev.filter(r => r.id !== id));
    }
  };

  const handleDeleteSection = async (ids: number[]) => {
    if (!confirm(`¿Estás seguro de eliminar toda esta tabla (${ids.length} filas)?`)) return;
    setIsSaving(true);
    for (const id of ids) {
      await deletePrestacion(id);
    }
    loadSheetData(activeSheet);
    setIsSaving(false);
  };

  const openEditModal = (section: any) => {
    const columnsForModal = section.headers.map((h: string) => ({
      name: section.labels[h] || h,
      type: section.types[h] || "text"
    }));
    setEditingSectionData({
      title: section.title,
      subtitle: section.subtitle,
      note: section.note,
      columns: columnsForModal,
      structuralIds: section.structuralIds,
      labels: section.labels,
      rows: section.rows
    });
    setModalMode("edit");
    setIsModalOpen(true);
  };

  const formatWithTypes = (val: any, type: string) => {
    if (type === 'price' && val !== null && val !== undefined && val !== '') {
      const cleanVal = String(val).replace(',', '.');
      const num = parseFloat(cleanVal);
      if (!isNaN(num)) {
        return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num);
      }
    }
    return val || "-";
  };
  const getColumnLetter = (idx: number) => {
    let temp, letter = '';
    let col = idx + 1;
    while (col > 0) {
      temp = (col - 1) % 26;
      letter = String.fromCharCode(temp + 65) + letter;
      col = (col - temp - 1) / 26;
    }
    return letter;
  };

  const handleDesignColorChange = (colKey: string, color: string, type: 'cell' | 'col') => {
      setDesignData((prev: any) => ({
          ...prev,
          [type === 'cell' ? `__cell_color_${colKey}` : `__col_color_${colKey}`]: color
      }));
  };

  const handleSaveDesign = async (headerRowId: number) => {
      const headerRow = data.find(r => r.id === headerRowId);
      if (!headerRow) return;
      setIsSaving(true);
      const updatedRowData = { ...headerRow.row_data, ...designData };
      const res = await updatePrestacion(headerRowId, updatedRowData);
      if (res.success) {
          setData(prev => prev.map(r => r.id === headerRowId ? { ...r, row_data: updatedRowData } : r));
      }
      setDesignModeSectionId(null);
      setDesignData(null);
      setIsSaving(false);
  };

  const handleCreateMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMonthTitle) return;
    setIsSaving(true);
    const rd = { "__EMPTY": newMonthTitle.toUpperCase(), "meta_part": "MONTH_TITLE", "__EMPTY_1": newMonthNote };
    if (editingMonthId !== null) {
       await updatePrestacion(editingMonthId, rd);
    } else {
       await handleAddRow('Federacion-PAMI', rd, undefined);
    }
    const freshRes = await getPrestacionesBySheet(activeSheet);
    if (freshRes.success) setData(freshRes.data || []);
    setIsMonthModalOpen(false);
    setNewMonthTitle('');
    setNewMonthNote('');
    setEditingMonthId(null);
    setIsSaving(false);
  };

  const openEditMonth = (monthId: number, currentName: string, currentNote: string) => {
    setEditingMonthId(monthId);
    setNewMonthTitle(currentName);
    setNewMonthNote(currentNote || '');
    setIsMonthModalOpen(true);
  };

  const renderSectionedView = () => {
    const rawSections: any[] = [];
    let currentSection: any = null;
    let currentMonth: string | null = null;
    let currentMonthId: number | null = null;
    let currentMonthNote: string = "";

    evaluatedData.forEach((row) => {
      const rd = row.row_data;
      const part = rd["meta_part"] || rd["__SECTION_PART__"];
      const entries = Object.entries(rd);
      const internalKeys = ['id', 'sheet_name', 'meta_part', '__SECTION_PART__', '__row_color'];
      const isInternalKey = (k: string) => internalKeys.includes(k) || k.startsWith('__cell_color_') || k.startsWith('__SECTION_');
      const textValues = entries.filter(([k, v]) => v !== null && String(v).trim() !== '' && !isInternalKey(k)).map(([_, v]) => v);

      const mainKey = Object.keys(rd).find(k => k === "__EMPTY" || k.toLowerCase().includes("laboratorio")) || Object.keys(rd)[0];
      const mainVal = mainKey ? rd[mainKey] : null;

      const isForcedMonth = part === "MONTH_TITLE";
      const isForcedTitle = part === "TITLE";
      const isForcedSubtitle = part === "SUBTITLE";
      const isForcedMetadata = part === "METADATA";
      const isForcedHeader = part === "HEADER";
      const isForcedNote = part === "NOTE";
      const isForcedData = part === "DATA";

      const isHeuristicTitle = !part && mainVal && textValues.length === 1 &&
        !String(mainVal).includes("NOTA:") && !String(mainVal).includes("Valores") && !String(mainVal).includes("actualizados") &&
        !String(mainVal).includes("Prestación") && mainVal !== "__METADATA__";

      if (isForcedMonth) {
        currentMonth = String(mainVal).trim();
        currentMonthId = row.id;
        currentMonthNote = rd["__EMPTY_1"] || "";
      } else if (isForcedTitle || isHeuristicTitle) {
        currentSection = {
          title: mainVal, subtitle: "", headers: [], labels: {}, types: {}, rows: [], note: "", allIds: [row.id],
          structuralIds: { title: row.id, subtitle: null, metadata: null, header: null, note: null },
          month: currentMonth,
          monthId: currentMonthId,
          monthNote: currentMonthNote
        };
        rawSections.push(currentSection);
      } else if (currentSection) {
        currentSection.allIds.push(row.id);
        if (isForcedSubtitle || (!part && (String(mainVal).includes("Valores") || String(mainVal).includes("actualizados")))) {
          currentSection.subtitle = mainVal;
          currentSection.structuralIds.subtitle = row.id;
        } else if (isForcedMetadata || mainVal === "__METADATA__") {
          currentSection.structuralIds.metadata = row.id;
          Object.keys(rd).forEach(k => { if (!isInternalKey(k)) currentSection.types[k] = rd[k]; });
          if (isExcelSheet) {
             let priceCols: string[] = [];
             if (activeSheet === "Delgado") {
               priceCols = ["__EMPTY_1", "__EMPTY_3", "__EMPTY_4", "__EMPTY_5", "__EMPTY_6", "__EMPTY_7", "__EMPTY_8", "__EMPTY_9"];
             } else if (activeSheet === "Cotizador") {
               priceCols = ["__EMPTY_1", "__EMPTY_4", "__EMPTY_5", "__EMPTY_6", "__EMPTY_7", "__EMPTY_8"];
             } else if (activeSheet === "Federacion-PAMI") {
               priceCols = ["__EMPTY_1", "__EMPTY_2", "__EMPTY_3", "__EMPTY_4", "__EMPTY_5", "__EMPTY_6", "__EMPTY_7"];
             }
             priceCols.forEach(c => currentSection.types[c] = "price");
          }
        } else if (isForcedHeader || (!part && (String(mainVal).includes("Prestaciones") || String(mainVal).includes("Nombre")))) {
          currentSection.structuralIds.header = row.id;
          currentSection.headers = Object.keys(rd).filter(k => !isInternalKey(k) && (rd[k] || k === mainKey));
          currentSection.headers.forEach((h: string) => currentSection.labels[h] = rd[h]);
          currentSection.colColors = {};
          currentSection.headerCellColors = {};
          currentSection.headers.forEach((h: string) => {
             if (rd[`__col_color_${h}`]) currentSection.colColors[h] = rd[`__col_color_${h}`];
             if (rd[`__cell_color_${h}`]) currentSection.headerCellColors[h] = rd[`__cell_color_${h}`];
          });
        } else if (isForcedNote || (!part && String(mainVal).includes("NOTA:"))) {
          currentSection.note = mainVal;
          currentSection.structuralIds.note = row.id;
        } else if (isForcedData || (!part && textValues.length > 0)) {
          currentSection.rows.push(row);
        }
      }
    });

    const lowerSearch = search.toLowerCase();
    const filteredSections = rawSections.filter(section => {
      if (!search) return true;
      if (String(section.title).toLowerCase().includes(lowerSearch)) return true;
      if (section.subtitle && String(section.subtitle).toLowerCase().includes(lowerSearch)) return true;
      return section.rows.some((row: any) => Object.values(row.row_data).some(v => String(v).toLowerCase().includes(lowerSearch)));
    });

    if (filteredSections.length === 0) return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>No se encontraron resultados.</div>;

    const renderSection = (section: any, idx: number) => (
      <div key={idx} className="section-block" style={{ background: 'var(--glass-bg)', borderRadius: '16px', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', padding: '1.5rem 0', border: '1px solid var(--glass-border)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 1.5rem', marginBottom: '1.5rem' }}>
          <div>
            <h3 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--primary)', margin: 0 }}>{section.title}</h3>
            {section.subtitle && <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginTop: '0.25rem', fontWeight: 600 }}>{section.subtitle}</p>}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button 
               onClick={() => {
                   if (designModeSectionId === section.structuralIds.header) {
                       handleSaveDesign(section.structuralIds.header);
                   } else {
                       setDesignModeSectionId(section.structuralIds.header);
                       const hd = data.find(r => r.id === section.structuralIds.header)?.row_data || {};
                       setDesignData(hd);
                   }
               }} 
               className={designModeSectionId === section.structuralIds.header ? "btn-small-primary" : "btn-small-secondary"}
               style={designModeSectionId === section.structuralIds.header ? { backgroundColor: 'var(--success)', color: 'white' } : {}}
            >
               <Palette size={14} /> <span>{designModeSectionId === section.structuralIds.header ? "Guardar Colores" : "Diseño"}</span>
            </button>
            <button onClick={() => openEditModal(section)} className="btn-small-secondary"><Settings size={14} /> <span>Editar Tabla</span></button>
            <button
              onClick={() => {
                const lastId = section.rows.length > 0
                  ? section.rows[section.rows.length - 1].id
                  : (section.structuralIds.note || section.structuralIds.header || section.structuralIds.subtitle || section.structuralIds.title);
                handleAddRow(activeSheet, { "__EMPTY": "Nueva Prestación...", "meta_part": "DATA" }, lastId);
              }}
              className="btn-small-primary"
            >
              <Plus size={14} /> <span>Agregar Fila</span>
            </button>
            <button onClick={() => handleDeleteSection(section.allIds)} className="btn-small-danger"><Trash2 size={14} /> <span>Eliminar Tabla</span></button>
          </div>
        </div>

        <div className="custom-scrollbar" style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: '70vh', borderTop: '1px solid var(--glass-border)', borderBottom: '1px solid var(--glass-border)', position: 'relative' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '800px' }}>
            <thead>
              <tr style={{ background: 'var(--glass-bg)', position: 'sticky', top: 0, zIndex: 10, boxShadow: '0 2px 4px rgba(0,0,0,0.05)' }}>
                <th style={{ width: '40px', background: 'var(--glass-border)', position: 'sticky', left: 0, zIndex: 12, textAlign: 'center', color: 'var(--text-muted)' }}>#</th>
                {(section.headers.length > 0 ? section.headers : columns).map((h: string) => {
                  if (h === 'id' || h === 'sheet_name' || h === 'meta_part' || h.startsWith('__cell_color_') || h === '__row_color' || h === '__SECTION_PART__' || h.startsWith('__col_color_')) return null;
                  const validCols = (section.headers.length > 0 ? section.headers : columns).filter((c: string) => !(c === 'id' || c === 'sheet_name' || c === 'meta_part' || c.startsWith('__cell_color_') || c === '__row_color' || c === '__SECTION_PART__' || c.startsWith('__col_color_')));
                  const colIdx = validCols.indexOf(h);
                  return (
                    <th key={h} style={{ padding: '1rem', textAlign: 'left', fontWeight: 800, color: 'var(--text-main)', borderBottom: '2px solid var(--primary)', whiteSpace: 'nowrap', backgroundColor: section.headerCellColors?.[h] || 'transparent' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '6px', textAlign: 'center', background: 'rgba(0,0,0,0.05)', borderRadius: '4px', padding: '2px 4px', width: 'fit-content', minWidth: '24px' }}>
                        {getColumnLetter(colIdx)}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        {designModeSectionId === section.structuralIds.header && (
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <input 
                              type="color" 
                              title="Color del nombre (celda)" 
                              value={designData?.[`__cell_color_${h}`] || section.headerCellColors?.[h] || "#ffffff"} 
                              onChange={(e) => handleDesignColorChange(h, e.target.value, 'cell')} 
                              style={{ width: '16px', height: '16px', padding: 0, border: 'none', cursor: 'pointer' }} 
                            />
                            <input 
                              type="color" 
                              title="Color de TODA la columna" 
                              value={designData?.[`__col_color_${h}`] || section.colColors?.[h] || "#ffffff"} 
                              onChange={(e) => handleDesignColorChange(h, e.target.value, 'col')} 
                              style={{ width: '16px', height: '16px', padding: 0, border: 'none', cursor: 'pointer', borderRadius: '50%' }} 
                            />
                          </div>
                        )}
                        {section.labels[h] || h}
                      </div>
                    </th>
                  );
                })}
                <th style={{ position: 'sticky', right: 0, background: 'var(--glass-bg)', borderBottom: '2px solid var(--primary)', zIndex: 11 }}></th>
              </tr>
            </thead>
            <tbody>
              {section.rows.map((row: any, i: number) => {
                const type = section.types[row] || 'text';
                return (
                  <tr 
                    key={row.id} 
                    draggable={editingRow === null}
                    onDragStart={(e) => handleDragStart(e, row.id)}
                    onDragOver={(e) => handleDragOver(e, row.id)}
                    onDrop={(e) => handleDrop(e, row.id)}
                    className={`table-row-hover ${dragOverRowId === row.id ? 'drag-over' : ''}`} 
                    style={{ borderBottom: '1px solid var(--glass-border)', backgroundColor: row.row_data.__row_color || (i % 2 === 0 ? 'transparent' : 'rgba(0,0,0,0.02)') }}
                  >
                    <td style={{ width: '40px', background: 'var(--glass-border)', position: 'sticky', left: 0, zIndex: 5, textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.85rem' }}>
                      {i + 1}
                    </td>
                    {(section.headers.length > 0 ? section.headers : columns).map((h: string) => {
                      if (h === 'id' || h === 'sheet_name' || h === 'meta_part' || h.startsWith('__cell_color_') || h === '__row_color' || h === '__SECTION_PART__' || h.startsWith('__col_color_')) return null;
                      const cellColor = row.row_data[`__cell_color_${h}`];
                      const colColor = designModeSectionId === section.structuralIds.header && designData?.[`__col_color_${h}`] 
                                        ? designData[`__col_color_${h}`] 
                                        : section.colColors?.[h];
                      const finalBg = cellColor || colColor || 'transparent';
                      const isPrice = section.types[h] === 'price';
                      const isDescriptionCol = h === '__EMPTY' || h === '__EMPTY_1' && section.headers.includes('__EMPTY_1');
                      return (
                        <td key={h} style={{ padding: '0.85rem 1rem', border: '1px solid var(--glass-border)', background: finalBg }}>
                          {editingRow === row.id ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
                                {isExcelSheet && <input type="color" title="Color de celda" value={editData[`__cell_color_${h}`] || "#ffffff"} onChange={(e) => setEditData({ ...editData, [`__cell_color_${h}`]: e.target.value })} style={{ width: '20px', height: '20px', padding: 0, border: 'none' }} />}
                                <input className="input-inline" value={editData[h] || ""} onChange={e => handleValueChange(h, e.target.value)} style={{ minWidth: isPrice ? '120px' : 'auto' }} />
                              </div>
                              {String(editData[h]).startsWith('=') && (
                                <div style={{ fontSize: '0.75rem', color: 'var(--primary)', marginTop: '2px', fontWeight: 600 }}>
                                   = {formatWithTypes(row.row_data[h], section.types[h] || 'text')}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span style={{ fontWeight: isDescriptionCol ? 600 : 400, fontFamily: isPrice ? 'Courier New, monospace' : 'inherit' }}>{formatWithTypes(row.row_data[h], section.types[h] || 'text')}</span>
                          )}
                        </td>
                      );
                    })}
                    <td style={{ textAlign: 'right', padding: '0.5rem 1rem', border: '1px solid var(--glass-border)', background: 'var(--table-sticky-bg)', position: 'sticky', right: 0, zIndex: 5 }}>
                      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                        {editingRow === row.id && isExcelSheet && (
                          <input type="color" title="Color de fila" value={editData?.__row_color || "#ffffff"} onChange={(e) => setEditData({ ...editData, __row_color: e.target.value })} style={{ width: '24px', height: '24px', padding: 0, border: 'none', borderRadius: '4px', cursor: 'pointer' }} />
                        )}
                        {editingRow === row.id ? <button onClick={() => handleSave(row.id)} className="btn-action save" style={{ color: 'var(--success)' }}><Save size={16} /></button> : <button onClick={() => handleEdit(row)} className="btn-action edit" style={{ color: 'var(--primary)' }}><Edit2 size={16} /></button>}
                        <button onClick={() => handleDelete(row.id)} className="btn-action delete" style={{ color: 'var(--danger)' }}><Trash2 size={16} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {section.note && (
          <div style={{ padding: '1.25rem', margin: '1.5rem', background: 'var(--bg-gradient-end)', borderRadius: '12px', border: '1.5px solid var(--glass-border)', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <div style={{ color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 800, whiteSpace: 'nowrap', marginTop: '2px' }}>[NOTA:]</div>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600, lineHeight: 1.5 }}>{section.note}</div>
          </div>
        )}
      </div>
    );

    const groupedByMonth: { [month: string]: any[] } = {};
    const noMonthSections: any[] = [];

    filteredSections.forEach(section => {
      if (section.month) {
        if (!groupedByMonth[section.month]) groupedByMonth[section.month] = [];
        groupedByMonth[section.month].push(section);
      } else {
        noMonthSections.push(section);
      }
    });

    const toggleMonth = (month: string) => {
      setExpandedMonths(prev => ({ ...prev, [month]: !prev[month] }));
    };

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3rem' }}>
        {noMonthSections.map((section, idx) => renderSection(section, idx))}

        {Object.keys(groupedByMonth).map(month => (
          <div key={month} style={{ border: '1px solid var(--glass-border)', borderRadius: '16px', background: 'var(--glass-bg)', overflow: 'hidden' }}>
            <div 
              onClick={() => toggleMonth(month)}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1.5rem 2rem', cursor: 'pointer', background: expandedMonths[month] ? 'rgba(14, 165, 233, 0.05)' : 'transparent', transition: 'background 0.2s' }}
            >
              <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ width: '8px', height: '24px', background: 'var(--primary)', borderRadius: '4px' }}></div>
                {month}
                {groupedByMonth[month][0]?.monthNote && (
                   <span style={{ fontSize: '1rem', color: 'var(--text-muted)', fontWeight: 500, marginLeft: '1rem', fontStyle: 'italic' }}>
                     {groupedByMonth[month][0].monthNote}
                   </span>
                )}
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <button 
                  onClick={(e) => { e.stopPropagation(); openEditMonth(groupedByMonth[month][0].monthId, month, groupedByMonth[month][0].monthNote); }}
                  className="btn-small-secondary"
                  style={{ background: 'white' }}
                >
                  <Edit2 size={14} /> Editar Mes
                </button>
                <div style={{ color: 'var(--primary)', fontWeight: 700 }}>
                  {expandedMonths[month] ? 'Ocultar ▲' : 'Ver Detalles ▼'}
                </div>
              </div>
            </div>
            
            {expandedMonths[month] && (
              <div style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '3rem', borderTop: '1px solid var(--glass-border)' }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                   <button 
                     className="btn-small-primary" 
                     onClick={() => { setModalMode("create"); setEditingSectionData({ month: month, monthId: groupedByMonth[month][0].monthId }); setIsModalOpen(true); }}
                   >
                     <Plus size={14} /> Crear Tabla en {month}
                   </button>
                </div>
                {groupedByMonth[month].map((section, idx) => renderSection(section, idx))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  // Búsqueda cruzada dentro del tab Cotizador
  const renderCotizadorCrossSearch = () => {
    const lowerSearch = search.toLowerCase();
    const SUBTAB_LABELS: {[k: string]: string} = {
      'Federacion-PAMI': 'Federacion PAMI',
      'Cotizador': 'Cotizador (Maria Andrea Delgado)',
      'Convenios Particulares': 'Convenios Particulares',
    };
    const SKIP_PARTS = ['TITLE', 'SUBTITLE', 'METADATA', 'HEADER', 'NOTE'];

    const grouped: {[sheet: string]: any[]} = {};
    COTIZADOR_SUBTABS.forEach(({ sheet }) => {
      const rows = cotizadorDataMap[sheet] || [];
      const matches = rows.filter(r => {
        const rd = r.row_data;
        if (SKIP_PARTS.includes(rd.meta_part)) return false;
        return Object.values(rd).some(v => String(v).toLowerCase().includes(lowerSearch));
      });
      if (matches.length > 0) grouped[sheet] = matches;
    });

    const totalFound = Object.values(grouped).reduce((acc, arr) => acc + arr.length, 0);
    if (totalFound === 0) return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>No se encontraron resultados en ninguna tabla del Cotizador.</div>;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div style={{ padding: '0.75rem 1rem', background: 'rgba(14,165,233,0.1)', borderRadius: '12px', border: '1px solid rgba(14,165,233,0.2)', fontSize: '0.9rem', color: 'var(--primary)', fontWeight: 600 }}>
          🔍 Se encontraron <strong>{totalFound}</strong> resultado(s) buscando <em>"{search}"</em> en {Object.keys(grouped).length} tabla(s)
        </div>
        {Object.entries(grouped).map(([sheet, rows]) => (
          <div key={sheet} style={{ background: 'var(--glass-bg)', borderRadius: '16px', border: '1px solid var(--glass-border)', overflow: 'hidden' }}>
            <div style={{ padding: '1rem 1.5rem', background: 'rgba(14,165,233,0.08)', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 800, color: 'var(--primary)', fontSize: '1rem' }}>📋 {SUBTAB_LABELS[sheet]}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', background: 'var(--glass-bg)', padding: '0.2rem 0.6rem', borderRadius: '20px', border: '1px solid var(--glass-border)' }}>{rows.length} resultado(s)</div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <tbody>
                  {rows.map((row: any) => {
                    const rd = row.row_data;
                    const mainVal = rd['__EMPTY'] || rd[Object.keys(rd).find(k => k !== 'meta_part') || ''] || '-';
                    return (
                      <tr
                        key={row.id}
                        onClick={() => { setActiveCotizadorSubTab(sheet); setSearch(''); }}
                        className="table-row-hover"
                        title={`Ver en ${SUBTAB_LABELS[sheet]}`}
                        style={{ cursor: 'pointer', borderBottom: '1px solid var(--glass-border)' }}
                      >
                        <td style={{ padding: '0.6rem 1rem', fontWeight: 600, minWidth: '200px' }}>{String(mainVal)}</td>
                        {Object.entries(rd).filter(([k]) => k !== '__EMPTY' && k !== 'meta_part' && !k.startsWith('__cell_color') && k !== '__row_color' && rd[k] !== '').slice(0, 5).map(([k, v]) => (
                          <td key={k} style={{ padding: '0.6rem 1rem', color: 'var(--text-muted)', textAlign: 'right' }}>
                            {typeof v === 'number' ? new Intl.NumberFormat('es-AR', {style:'currency',currency:'ARS',maximumFractionDigits:2}).format(v as number) : String(v)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100vh', padding: '1rem' }}>
      {/* Header */}
      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 className="navidad-module-title" style={{ fontSize: '1.75rem', fontWeight: 800, gap: '0.75rem', margin: 0 }}>
            <PrestacionesIcon size={32} style={{ stroke: 'var(--primary)' }} /> <span className="navidad-title-text">Módulo de Prestaciones</span>
            <span style={{ fontSize: '0.7rem', opacity: 0.3, fontWeight: 400 }}>v3.7</span>
          </h2>
        </div>
        <div style={{ display: 'flex', gap: '1rem', flex: 1, maxWidth: '500px' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={18} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }} />
            <input
              type="text"
              placeholder={activeMainTab === 'cotizador' ? 'Buscar en todas las tablas del Cotizador...' : 'Buscar...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="modern-input"
              style={{ width: '100%', paddingLeft: '2.5rem' }}
            />
          </div>
          {data.some(r => r.row_data["meta_part"]) && (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {activeMainTab === 'federacion_pami' && (
                <button 
                  className="btn-primary" 
                  onClick={() => setIsMonthModalOpen(true)} 
                  disabled={isSaving}
                >
                  <Plus size={18} /> Nuevo Mes
                </button>
              )}
              <button className="btn-primary" onClick={() => { setModalMode("create"); setEditingSectionData(null); setIsModalOpen(true); }} disabled={isSaving}>
                <Plus size={18} /> Crear Tabla
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Pestañas principales: General | Federacion PAMI | Cotizador */}
      <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', paddingBottom: '0', borderBottom: '2px solid var(--glass-border)' }}>
        <button
          onClick={() => { setActiveMainTab('general'); setSearch(''); }}
          className={activeMainTab === 'general' ? 'tab-active' : 'tab-inactive'}
        >GENERAL</button>
        <button
          onClick={() => { setActiveMainTab('federacion_pami'); setSearch(''); }}
          className={activeMainTab === 'federacion_pami' ? 'tab-active' : 'tab-inactive'}
        >FEDERACION PAMI</button>
        <button
          onClick={() => { setActiveMainTab('cotizador'); setSearch(''); }}
          className={activeMainTab === 'cotizador' ? 'tab-active' : 'tab-inactive'}
        >COTIZADOR</button>
      </div>

      {/* Sub-pestañas dentro de Cotizador */}
      {activeMainTab === 'cotizador' && (
        <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', paddingBottom: '0.5rem', borderBottom: '1px solid var(--glass-border)', paddingLeft: '0.5rem' }}>
          {COTIZADOR_SUBTABS.map(({ label, sheet }) => (
            <button
              key={sheet}
              onClick={() => { setActiveCotizadorSubTab(sheet); setSearch(''); }}
              style={{
                padding: '0.45rem 1rem',
                background: activeCotizadorSubTab === sheet ? 'rgba(14,165,233,0.15)' : 'transparent',
                color: activeCotizadorSubTab === sheet ? 'var(--primary)' : 'var(--text-muted)',
                border: activeCotizadorSubTab === sheet ? '1px solid rgba(14,165,233,0.4)' : '1px solid var(--glass-border)',
                borderRadius: '8px',
                fontSize: '0.85rem',
                fontWeight: activeCotizadorSubTab === sheet ? 700 : 400,
                cursor: 'pointer',
                transition: 'all 0.2s'
              }}
            >{label}</button>
          ))}
          {search && !loadingCotizadorAll && (
            <div style={{ marginLeft: 'auto', padding: '0.45rem 0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Search size={13} /> Buscando en todas las tablas...
            </div>
          )}
        </div>
      )}

      {/* Contenido */}
      <div style={{ flex: 1 }}>{loading ? (
        <div style={{ padding: '4rem', textAlign: 'center' }}><Loader2 size={48} className="animate-spin" /><p>Cargando...</p></div>
      ) : (
        // Búsqueda cruzada en Cotizador cuando hay query
        activeMainTab === 'cotizador' && search && !loadingCotizadorAll ? renderCotizadorCrossSearch() :
        activeMainTab === 'cotizador' && search && loadingCotizadorAll ? (
          <div style={{ padding: '4rem', textAlign: 'center' }}><Loader2 size={32} className="animate-spin" style={{ margin: '0 auto' }} /><p>Cargando datos para búsqueda...</p></div>
        ) :
        isStructuredSheet ? renderSectionedView() : (
        <div className="glass-panel" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={{ background: 'var(--glass-bg)' }}>{columns.map(col => <th key={col} style={{ padding: '1rem', textAlign: 'left', fontWeight: 700 }}>{col}</th>)}<th></th></tr></thead>
            <tbody>
              {filteredData.map(row => (
                <tr key={row.id}>
                  {columns.map(col => (<td key={col} style={{ padding: '0.75rem 1rem' }}>{editingRow === row.id ? <input className="input-inline" value={editData[col] || ""} onChange={e => handleValueChange(col, e.target.value)} /> : formatWithTypes(row.row_data[col], 'text')}</td>))}
                  <td style={{ textAlign: 'right' }}>{editingRow === row.id ? <button onClick={() => handleSave(row.id)} className="btn-action save"><Save size={14} /></button> : <button onClick={() => handleEdit(row)} className="btn-action edit"><Edit2 size={14} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}</div>
      <CreateSectionModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSubmit={handleTableStructureSubmit} mode={modalMode} initialData={editingSectionData} />
      <style jsx>{`
        .modern-input { background: var(--glass-bg); border: 1px solid var(--glass-border); border-radius: 12px; padding: 0.6rem 1rem; }
        .tab-active { padding: 0.6rem 1.2rem; background: var(--primary); color: white; border: none; border-radius: 12px 12px 0 0; font-weight: 700; cursor: pointer; }
        .tab-inactive { padding: 0.6rem 1.2rem; background: var(--glass-bg); color: var(--text-muted); border: 1px solid var(--glass-border); border-bottom: none; border-radius: 12px 12px 0 0; cursor: pointer; }
        .btn-primary { background: var(--primary); color: white; border: none; padding: 0.6rem 1.2rem; border-radius: 12px; font-weight: 700; display: flex; align-items: center; gap: 0.5rem; cursor: pointer; box-shadow: 0 4px 6px rgba(0,0,0,0.1); transition: all 0.2s; }
        .btn-primary:hover { opacity: 0.9; transform: translateY(-1px); }
        .btn-small-primary { background: var(--primary); color: white !important; border: none; padding: 0.4rem 0.8rem; border-radius: 8px; font-size: 0.8rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; box-shadow: 0 2px 4px rgba(0,0,0,0.2); transition: all 0.2s; }
        .btn-small-primary span, .btn-small-primary svg { color: white !important; }
        .btn-small-secondary { background: #e2e8f0; color: #334155 !important; border: none; padding: 0.4rem 0.8rem; border-radius: 8px; font-size: 0.8rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; box-shadow: 0 2px 4px rgba(0,0,0,0.1); transition: all 0.2s; }
        .btn-small-secondary span, .btn-small-secondary svg { color: #334155 !important; }
        .btn-small-danger { background: #ef4444; color: white !important; border: none; padding: 0.4rem 0.8rem; border-radius: 8px; font-size: 0.8rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; box-shadow: 0 2px 4px rgba(239, 68, 68, 0.3); transition: all 0.2s; }
        .btn-small-danger span, .btn-small-danger svg { color: white !important; }
        .btn-small-primary:hover, .btn-small-secondary:hover, .btn-small-danger:hover { opacity: 0.9; transform: translateY(-1px); }
        .input-inline { width: 100%; border: 1px solid var(--primary); border-radius: 4px; padding: 0.3rem; background: var(--glass-bg); color: var(--text-main); }
        .input-inline-area { width: 100%; border: 1px solid var(--primary); border-radius: 6px; padding: 0.5rem; min-height: 80px; font-family: inherit; font-size: 0.9rem; resize: vertical; background: var(--glass-bg); color: var(--text-main); }
        .btn-action { background: none; border: none; cursor: pointer; }
        .btn-action.save { color: var(--success); }
        .btn-action.edit { color: var(--primary); }
        .btn-action.delete { color: var(--danger); }
        .glass-panel { background: var(--glass-bg); border-radius: 16px; border: 1px solid var(--glass-border); }
        .table-row-hover:hover { background: rgba(14, 165, 233, 0.05); }
        .custom-scrollbar::-webkit-scrollbar {
          height: 12px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: var(--bg-gradient-end);
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: var(--text-muted);
          border-radius: 6px;
          border: 3px solid var(--bg-gradient-end);
          opacity: 0.5;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          opacity: 1;
        }
      `}</style>

      {isMonthModalOpen && (
        <div className="modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.4)', backdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
          <div className="modal-content glass-panel" style={{ background: 'white', padding: '2rem', borderRadius: '24px', maxWidth: '500px', width: '100%' }}>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: '1.5rem', color: 'var(--primary)' }}>{editingMonthId !== null ? 'Editar Mes' : 'Crear Nuevo Mes'}</h2>
            <form onSubmit={handleCreateMonth} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b' }}>Nombre del Mes</label>
                <input type="text" className="modern-input" placeholder="Ej: ENERO 2027" value={newMonthTitle} onChange={e => setNewMonthTitle(e.target.value)} required />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b' }}>Descripción / Nota (Opcional)</label>
                <input type="text" className="modern-input" placeholder="Ej: Valores actualizados al..." value={newMonthNote} onChange={e => setNewMonthNote(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                <button type="button" onClick={() => { setIsMonthModalOpen(false); setEditingMonthId(null); }} className="btn-secondary" style={{ flex: 1, padding: '0.75rem' }}>Cancelar</button>
                <button type="submit" className="btn-primary" style={{ flex: 1, padding: '0.75rem' }} disabled={isSaving}>{editingMonthId !== null ? 'Guardar Cambios' : 'Crear Mes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
