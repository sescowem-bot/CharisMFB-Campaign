'use client';

import {FileDown} from 'lucide-react';

export function ReportExportActions(){
  return <button className="btn secondary report-print-action" type="button" onClick={()=>window.print()}>
    <FileDown size={16}/> Export dashboard PDF
  </button>;
}
