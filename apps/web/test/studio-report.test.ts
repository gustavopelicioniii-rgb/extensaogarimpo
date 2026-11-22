import { expect, test } from "vitest";
import { moneyCents, readStudioReport } from "../src/nx/studio-report";
test("imports Portuguese CSV with quoted titles, dates, repeated rows and summary excluded",()=>{
 const report=readStudioReport('\uFEFFData;Conteúdo;Título do vídeo;Visualizações\r\n19/11/2026;AAA;"Oi; ""tudo bem?""";1.200\r\n2026-11-18;BBB;Outro;250\r\n19/11/2026;AAA;Oi;15\r\n;Total;;1465');
 expect(report.daily).toEqual([{label:"2026-11-18",value:250},{label:"2026-11-19",value:1215}]);
 expect(report.videos).toEqual([{label:"Oi",value:1215},{label:"Outro",value:250}]);
 expect(report.byDay.get("2026-11-18")).toEqual([{label:"Outro",value:250}]);
});
test("imports an English video ranking and rejects malformed or incompatible CSV",()=>{
 expect(readStudioReport('Content,Video title,Views\nabc,"Car, boat",900\nTotal,,900').videos).toEqual([{label:"Car, boat",value:900}]);
 expect(()=>readStudioReport('Date,Revenue\n2026-11-01,33')).toThrow();
 expect(()=>readStudioReport('Date,Views\n2026-02-30,12')).toThrow();
 expect(()=>readStudioReport('Vídeo,Views\n"Q,21')).toThrow();
});
test("works with cents and disallows currency ambiguities",()=>{
 expect(moneyCents("1200,35")).toBe(120035);
 expect(moneyCents("1.200,35")).toBeNull();
 expect(moneyCents("4.345")).toBeNull();
});

