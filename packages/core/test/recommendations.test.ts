import { expect, it } from "vitest";
import { matchesRadarPreferences, recommendationReasons, type VideoCard } from "../src";
const video={title:"Classic cars",nicheName:"Carros",audioLanguage:"en-US",subs:500,isShort:false,outlier:3,vph:null,vphLifetime:50,publishedAt:"2026-11-17T00:00:00Z",isFaceless:true} as VideoCard;
it("combina tema, idioma, formato e inscritos sem aceitar metadados ausentes",()=>{
 const prefs={topic:"classic",languages:["en"],format:"long" as const,maxSubs:1000};
 expect(matchesRadarPreferences(video,prefs)).toBe(true);
 for(const change of [{isShort:true},{subs:null},{audioLanguage:null},{title:"Outro tema",nicheName:null}]) expect(matchesRadarPreferences({...video,...change},prefs)).toBe(false);
 expect(matchesRadarPreferences(video)).toBe(true);
});
it("distingue média histórica de ritmo medido sem inventar aceleração",()=>{
 const reasons=recommendationReasons(video,Date.parse("2026-11-18T00:00:00Z"));
 expect(reasons).toContain("Ritmo estimado pela média desde a publicação");
 expect(reasons).not.toContain("Ritmo medido entre as últimas coletas");
 expect(recommendationReasons({...video,vph:70})).toContain("Ritmo medido entre as últimas coletas");
});
