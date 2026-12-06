import * as XLSX from 'xlsx';
import {dimensions, valueFor, weightFor, type Allocation, type Mode, type Position} from './portfolio';
import {fixedIncomeAllocations, fixedIncomeCrossTab, rfBucketLabel, rfPercentage} from './portfolio-rf';

export interface ExportRow {[header:string]:string|number}

const dimensionLabel=(key:string)=>dimensions.find(d=>d.key===key)?.label??key;

export function buildDistributionRows(rows:Allocation[],mode:Mode,label:string):ExportRow[]{
  return rows.map(r=>({[label]:r.bucket_name,'Valor':valueFor(r,mode),'Peso (%)':weightFor(r,mode),'Ativos':r.positions_count}));
}

export function buildRfRows(allocations:Allocation[],mode:Mode):ExportRow[]{
  const {rows,total}=fixedIncomeAllocations(allocations,mode);
  return rows.map(r=>({'Indexador':rfBucketLabel(r),'Valor':valueFor(r,mode),'% da renda fixa':r.bucket_code==='FORA_RF'?0:rfPercentage(valueFor(r,mode),total),'% do patrimônio':weightFor(r,mode),'Ativos':r.positions_count}));
}

export function buildCrossTabRows(positions:Position[],mode:Mode):ExportRow[]{
  const cross=fixedIncomeCrossTab(positions,mode);
  const pick=(values:Record<string,number>)=>Object.fromEntries(cross.cols.map(c=>[c.label,values[c.code]??0]));
  const rows=cross.rows.map(r=>({'Classe':r.name,...pick(r.values),'Total':r.total}));
  rows.push({'Classe':'Total',...pick(cross.totals),'Total':cross.total});
  return rows;
}

function sheetFrom(rows:ExportRow[],percentHeaders:string[]){
  const sheet=XLSX.utils.json_to_sheet(rows);
  const headers=rows.length>0?Object.keys(rows[0] as ExportRow):[];
  sheet['!cols']=headers.map(h=>({wch:Math.max(h.length+2,16)}));
  headers.forEach((h,col)=>{
    if(!percentHeaders.includes(h))return;
    rows.forEach((_,row)=>{
      const cell=sheet[XLSX.utils.encode_cell({r:row+1,c:col})];
      if(cell&&typeof cell.v==='number'){cell.v=cell.v/100;cell.z='0.00%';}
    });
  });
  return sheet;
}

function downloadBlob(blob:Blob,filename:string){
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

export function exportDistribution(dimension:string,allocations:Allocation[],positions:Position[],mode:Mode){
  const book=XLSX.utils.book_new();
  const label=dimensionLabel(dimension);
  if(dimension==='RF_INDEXER'){
    XLSX.utils.book_append_sheet(book,sheetFrom(buildRfRows(allocations,mode),['% da renda fixa','% do patrimônio']),'Renda fixa');
    XLSX.utils.book_append_sheet(book,sheetFrom(buildCrossTabRows(positions,mode),[]),'Classe x Indexador');
  }else{
    const rows=allocations.filter(r=>r.dimension===dimension).sort((a,b)=>b.gross_value-a.gross_value);
    XLSX.utils.book_append_sheet(book,sheetFrom(buildDistributionRows(rows,mode,label),['Peso (%)']),'Distribuição');
  }
  const data=XLSX.write(book,{bookType:'xlsx',type:'array'});
  downloadBlob(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),`distribuicao-${label.toLowerCase().replace(/\s+/g,'-')}-${mode}.xlsx`);
}
