const cell=v=>typeof v==='number'&&Number.isFinite(v)?String(v):'"'+String(v??'').replace(/^([\s\uFEFF]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
export const csvText=rows=>'\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
function excelCell(value){
  const type=Number.isFinite(value)?'Number':'String';
  const content=String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return '<Cell><Data ss:Type="'+type+'">'+content+'</Data></Cell>';
}
export const excelXml=rows=>'<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>'+
  '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Records"><Table>'+
  rows.map(row=>'<Row>'+row.map(excelCell).join('')+'</Row>').join('')+'</Table></Worksheet></Workbook>';
