'use client';
import {FileDown} from 'lucide-react';
export function ReportExportActions({href}:{href:string}){return <a className="btn secondary report-export-button" href={href} download><FileDown size={16}/> Download PDF</a>;}
