// Local server for the to-do list. No dependencies. Run: node server.js
// Serves index.html and stores your tasks in data/tasks.json, so updating index.html never loses them.
const http=require("http"), fs=require("fs"), path=require("path");
const PORT=Number(process.env.PORT)||4173, HOST="127.0.0.1";
const DIR=__dirname, DATA=path.join(DIR,"data"), FILE=path.join(DATA,"tasks.json");
fs.mkdirSync(DATA,{recursive:true});
http.createServer((req,res)=>{
  const url=req.url.split("?")[0];
  if(url==="/api/state"){
    if(req.method==="GET"){
      res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
      return res.end(fs.existsSync(FILE)?fs.readFileSync(FILE):"{}");
    }
    if(req.method==="PUT"){
      if(req.headers.origin&&!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin)){ res.writeHead(403); return res.end(); }
      let body=""; req.on("data",c=>{ body+=c; if(body.length>50e6) req.destroy(); });
      req.on("end",()=>{
        try{
          JSON.parse(body);
          if(fs.existsSync(FILE)) fs.copyFileSync(FILE,FILE+".bak");
          fs.writeFileSync(FILE+".tmp",body); fs.renameSync(FILE+".tmp",FILE);
          res.writeHead(204); res.end();
        }catch(e){ res.writeHead(400); res.end(); }
      });
      return;
    }
    res.writeHead(405); return res.end();
  }
  if(url==="/"||url==="/index.html"){
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});
    return res.end(fs.readFileSync(path.join(DIR,"index.html")));
  }
  if(url==="/bg.html"){
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-cache"});
    return res.end(fs.readFileSync(path.join(DIR,"bg.html")));
  }
  if(url==="/koi-background.js"){
    res.writeHead(200,{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-cache"});
    return res.end(fs.readFileSync(path.join(DIR,"koi-background.js")));
  }
  res.writeHead(404); res.end("Not found");
}).listen(PORT,HOST,()=>console.log("To-do list running at http://localhost:"+PORT+"\nTasks are saved in "+FILE));
