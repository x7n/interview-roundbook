import {readFileSync} from "node:fs";
import {multi,assignments} from "../fixtures/employers.ts";
import {pdf} from "../fixtures/assignments.ts";
import {startApp} from "../support.ts";
import {test,expect} from "./browser.ts";

for(const width of [390,1280]) for(const ext of ["md","pdf"]){
  const file=()=>ext==="md"?Buffer.from(multi):pdf(multi.replace(/[*_]/g,""));
  test("all employers through structured review, save and exports "+ext+width,async({page,t})=>{
    const app=await startApp(t);
    await page.setViewportSize({width,height:840});
    await page.goto(app.base+"/#/resume");
    await page.locator("input[type=file]").setInputFiles({name:"multi."+ext,mimeType:ext==="md"?"text/markdown":"application/pdf",buffer:await file()});

    const click=(name:string)=>page.getByRole("button",{name,exact:true}).click();
    const details=page.getByRole("textbox",{name:"Achievements and responsibilities"});
    async function verify(){
      await expect(page.locator(".resume-employer")).toHaveCount(3);
      await expect(page.locator(".assignment")).toHaveCount(4);
      for(const [i,[company,team,role,start,end,location,id]] of assignments.entries()){
        const row=page.locator(".assignment").nth(i);
        const field=(name:string)=>row.getByLabel(name,{exact:true});
        const group=page.locator(".resume-employer").filter({has:page.locator("h3").and(page.getByRole("heading",{name:company,exact:true}))});
        await expect(group.getByLabel("Company",{exact:true})).toHaveValue(company);
        await expect(row.getByLabel("Company",{exact:true})).toHaveCount(0);
        await expect(row.getByLabel(/Present ·/)).toBeVisible();
        for(const [key,value] of Object.entries({Team:team,Role:role,Start:start,"Location (optional)":location}))
          await expect(field(key)).toHaveValue(value);
        if(end==="Present") await expect(field("End")).toBeDisabled();
        else await expect(field("End")).toHaveValue(end);
        expect((await details.nth(i).inputValue()).match(/[A-D]\d{3}/g)).toEqual([id]);
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
    }
    await verify();
    await details.last().fill("• Revised forecasts D404.");
    await click("Save as version 1");
    await expect(page.getByRole("heading",{name:"General v1"})).toBeVisible();
    await page.reload();
    await verify();
    await click("Preview");
    const sheet=page.locator(".sheet");
    await expect(sheet).toContainText("Revised forecasts D404.");
    for(const row of assignments) for(const word of row) await expect(sheet).toContainText(word);
    const pending=page.waitForEvent("download");
    await click("Download Markdown");
    const text=readFileSync(await (await pending).path(),"utf8");
    const href=await page.getByRole("link",{name:"Download PDF"}).getAttribute("href");
    const exported=await page.request.get(app.base+href);
    const result=await app.raw("POST","/api/resumes/import",{headers:{"x-file-name":"again.pdf"},body:new Uint8Array(await exported.body())});
    for(const body of [text,(await result.json()).text]){
      expect(body).toContain("Revised forecasts D404.");
      for(const row of assignments) for(const word of row) expect(body).toContain(word);
    }
  });
  test("recover selected original assignments without overwriting edits "+ext+width,async({page,t})=>{
    const app=await startApp(t);
    const result=await app.raw("POST","/api/resumes/import",{headers:{"x-file-name":"multi."+ext},body:new Uint8Array(await file())});
    const {fileId}=await result.json();
    const body="# Alex Example\n## Experience\n### Senior Software Engineer, Harbor Labs | Team: Cloud Reliability | London, UK | 2017.2–2019.12\n- My saved edit.\n## Skills\nManual skills";
    const {versionId}=await app.api("POST","/api/resumes",{name:"General",fileId,body});
    await page.setViewportSize({width,height:840});
    await page.goto(app.base+"/#/resume");
    const review=page.getByText("Review original assignments");
    const choose=(id:string)=>page.getByRole("dialog").locator("article").filter({hasText:id}).getByRole("button").click();
    await review.click();
    await choose("D404");
    await review.click();
    await choose("C303");
    await page.getByText("Save as version 2").click();
    await expect(page.getByRole("heading",{name:"General v2"})).toBeVisible();
    await page.reload();
    await page.getByRole("button",{name:"Preview",exact:true}).click();
    const sheet=page.locator(".sheet");
    for(const word of ["My saved edit.","Manual skills","C303","D404"]) await expect(sheet).toContainText(word);
    await expect(sheet).not.toContainText("A101");
    expect((await app.api("GET","/api/versions/"+versionId)).body).toBe(body);
  });
}
