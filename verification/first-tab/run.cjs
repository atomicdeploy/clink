// Run with Node.js, node-pty and @xterm/headless on Windows.
const pty = require("node-pty");
const { Terminal } = require("@xterm/headless");
const fs = require("node:fs");
const path = require("node:path");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const root = path.resolve(process.argv[2] || ".");
const only = process.argv[3] || "minimal";
const batch = process.argv[4] || "trial";
const scripts = process.env.TEST_COMPLETIONS;
const cases = {
  minimal: [
    ...[1,2,3,4,5].map(i => ({id:"paste-"+i})),
    {id:"no-file", file:false},
    {id:"separate", input:["whoami ","zzp"]},
    {id:"suggestions-off", enable:false},
    {id:"default-strategy", strategy:"match_prev_cmd history completion"},
    {id:"history-only", strategy:"history"},
    {id:"preloaded", preload:true},
    {id:"no-matcher", noMatcher:true, want:"whoami zzp-file.txt"},
  ],
  cli: [
    {id:"arduino", input:["arduino-cli core ins"], want:"arduino-cli core install"},
    {id:"github", input:["gh pr list --json title,nu"], want:"gh pr list --json title,number"},
    {id:"rclone", input:["rclone ls sample:Bl"], want:"rclone ls sample:Blink/"},
    {id:"arduino-separate", input:["arduino-cli ","core ins"], want:"arduino-cli core install"},
    {id:"github-separate", input:["gh ","pr list --json title,nu"], want:"gh pr list --json title,number"},
    {id:"rclone-separate", input:["rclone ","ls sample:Bl"], want:"rclone ls sample:Blink/"},
  ]
};
function make(name) {fs.mkdirSync(name,{recursive:true});return name}
function write(file,data) {fs.writeFileSync(file,data.replace(/\r?\n/g,"\r\n"))}
async function run(which,test) {
  const cmd = test.input || ["whoami zzp"];
  const wanted = test.want || "whoami zzprobe";
  const bin = path.join(root,which);
  const version = fs.readFileSync(path.join(bin,"revision.txt"),"utf8").trim();
  const dir = path.join(root,"trials",batch,which,test.id);
  if (fs.existsSync(dir)) throw Error("Pick another batch name for a fresh profile");
  const profile=make(path.join(dir,"profile")), cwd=make(path.join(dir,"demo"));
  const lua=make(path.join(dir,"scripts")), comp=make(path.join(lua,"completions"));
  const cli=only==="cli";
  if(cli && !scripts) throw Error("Set TEST_COMPLETIONS to a checkout of #224");
  if(cli) {
    make(path.join(cwd,"Blink"));
    write(path.join(dir,"local.conf"),"[sample]\ntype = local\n");
  } else {
    if(test.file!==false) write(path.join(cwd,"zzp-file.txt"),"file fallback\n");
    if(!test.noMatcher)write(path.join(test.preload?lua:comp,"whoami.lua"),
        'clink.argmatcher("whoami"):addarg({"zzprobe"})\n');
  }
  write(path.join(profile,"clink_settings"),[
    "clink.autoupdate = off", "history.save = false", "clink.default_bindings = bash",
    "autosuggest.enable = "+(test.enable!==false), "autosuggest.async = true",
    "autosuggest.strategy = "+(test.strategy||"completion"), "autosuggest.hint = false", ""
  ].join("\n"));
  // The extra binding only reads the current line after Tab in the CLI checks.
  if(cli)write(path.join(lua,"readback.lua"),
    'function readback(b)\n    local f = assert(io.open(os.getenv("INPUT_RECORD"), "wb"))\n    f:write(b:getbuffer())\n    f:close()\nend\n');
  write(path.join(profile,".inputrc"),'"\\C-i": complete\n"\\C-u": unix-line-discard\n'+
      (cli?'"\\C-x!": "luafunc:readback"\n':""));
  const env = {...process.env, CLINK_NOAUTORUN:"1", CLINK_PROFILE:profile, CLINK_PATH:cli?lua+";"+scripts:lua,
    CLINK_COMPLETIONS_DIR:cli?"":comp, CLINK_EXE:path.join(bin,"clink_x64.exe"), PROMPT:"$G$S",
    INPUT_RECORD:path.join(dir,"buffer.txt"), RCLONE_CONFIG:path.join(dir,"local.conf"),
    RCLONE_CACHE_DIR:path.join(dir,"cache"), GH_CONFIG_DIR:make(path.join(dir,"gh")),
    GH_PROMPT_DISABLED:"1", GH_NO_UPDATE_NOTIFIER:"1", GH_NO_EXTENSION_UPDATE_NOTIFIER:"1"};
  for(const key of Object.keys(env))if(/^(GH_(TOKEN|ENTERPRISE_TOKEN|HOST|REPO)|GITHUB_(TOKEN|ENTERPRISE_TOKEN)|RCLONE_CONFIG_.+|CLINK_LOG_GENERATORS)$/i.test(key))delete env[key];
  const start=path.join(dir,"start.cmd");
  write(start,'@echo off\nprompt $G$S\n"%CLINK_EXE%" inject --quiet --profile "%CLINK_PROFILE%" --scripts "%CLINK_PATH%"\n');
  const term=new Terminal({cols:112,rows:24,allowProposedApi:true});
  const proc=pty.spawn(process.env.ComSpec,["/d","/q","/k",start],{cwd,env,cols:112,rows:24,name:"xterm-256color"});
  let bytes="",last=Date.now();
  const done=new Promise(resolve=>proc.onExit(resolve));
  proc.onData(d=>{last=Date.now();bytes+=d;term.write(d)});
  term.onData(d=>proc.write(d));
  function screen(){
    const b=term.buffer.active;
    return {text:b.getLine(b.cursorY+b.viewportY).translateToString(true,0,b.cursorX).trimEnd(),cursor:b.cursorX};
  }
  async function send(s,ms) {
    proc.write(s); await sleep(ms);
    for(let i=0;i<30 && Date.now()-last<100;i++)await sleep(50);
  }
  try{
    for(let i=0;i<65 && screen().text!==">";i++)await sleep(100);
    if(screen().text!==">")throw Error("Missing fresh prompt");
    await sleep(350);
    for(const word of cmd)await send(word,500);
    const input=screen();
    if(input.text!=="> "+cmd.join(""))throw Error("Wrong input before Tab "+JSON.stringify(input));
    await send("\t",cli?2500:700);
    const completed=screen();
    if(cli)await send("\x18!",350);
    const line=cli?fs.readFileSync(env.INPUT_RECORD,"utf8").trimEnd():completed.text.slice(2);
    if(completed.text!=="> "+line)throw Error("The visible line and edit buffer disagree");
    const log=fs.readFileSync(path.join(profile,"clink.log"),"utf8");
    const build=log.match(/Clink version ([^\r\n]+)/)?.[1];
    if(!build || !build.includes(version.slice(0,6)))throw Error("Unexpected Clink build "+build);
    if(!cli&&!test.preload&&!log.includes("Loaded 0 Lua scripts"))throw Error("Unexpected startup scripts");
    if(/stack traceback|match generator failed/i.test(bytes))throw Error("Script error");
    const row={variant:which,build,case:test.id,input:cmd.join(""),result:line,expected:wanted,pass:line===wanted};
    fs.writeFileSync(path.join(dir,"screen.vt"),bytes);
    write(path.join(dir,"result.json"),JSON.stringify(row,null,2));
    console.log(JSON.stringify(row));
  } finally {
    await send("\x15",180);
    if(screen().text===">"&&screen().cursor===2)proc.write("exit\r");
    else proc.kill();
    await Promise.race([done,sleep(500)]);
    term.dispose();
  }
}
(async()=>{
  for(const t of cases[only])for(const v of ["before","after"])await run(v,t);
  setTimeout(()=>process.exit(0),450);
})().catch(err=>{console.error(err);process.exit(1)});
