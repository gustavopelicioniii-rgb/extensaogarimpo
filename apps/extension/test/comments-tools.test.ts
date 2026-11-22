// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { loadedComments, openComments } from "../src/content/comments-tools";
test("only filters loaded YouTube comments and safely renders text",()=>{
 document.body.innerHTML='<ytd-comments><ytd-comment-view-model><div id="content-text">Qual é o motor?</div></ytd-comment-view-model><ytd-comment-renderer><div id="content-text">Outro texto &lt;script&gt;</div></ytd-comment-renderer></ytd-comments><div id="content-text">Ignore</div>';
 expect(loadedComments().map(x=>x.text)).toEqual(["Qual é o motor?","Outro texto <script>"]);
 openComments("filter",{filter:true,analysis:true,select:true});
 const dialog=document.querySelector("dialog")!;
 const search=dialog.querySelector<HTMLInputElement>('input[type="search"]')!;
 search.value="MOTOR"; search.dispatchEvent(new Event("input"));
 expect(dialog.querySelector(".grm-comment-results")?.textContent).toContain("Qual é o motor?");
 expect(dialog.querySelector(".grm-comment-results")?.textContent).not.toContain("Outro texto");
 expect(dialog.querySelector("script")).toBeNull();
 dialog.remove();
});

