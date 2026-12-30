// Nenhuma permissão de escrita no banco. A sessão é verificada pelo Supabase Auth.
const origin = "https://cyagoimoveis-del.github.io";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (data:unknown,status=200) => Response.json(data,{status,headers:cors});
const fail = (error:string,status:number) => reply({error},status);
const schema = {
  type:"object",additionalProperties:false,
  required:["resposta","rascunho"],
  properties:{
    resposta:{type:"string"},
    rascunho:{anyOf:[{type:"null"},{type:"object",additionalProperties:false,
      required:["nome","codigo","fornecedor","quantidade"],
      properties:{nome:{type:"string"},codigo:{type:"string"},fornecedor:{type:"string"},quantidade:{type:"integer"}}
    }]}
  }
};
Deno.serve(async(req:Request)=>{
  if(req.headers.get("origin")!==origin)return fail("origin",403);
  if(req.method==="OPTIONS")return new Response(null,{headers:cors,status:204});
  if(req.method!=="POST")return fail("method",405);
  const authorization=req.headers.get("authorization");
  if(!authorization?.startsWith("Bearer "))return fail("session",401);
  const env=(k:string)=>Deno.env.get(k)||"";
  try{
    const auth=await fetch(env("SUPABASE_URL")+"/auth/v1/user",{
      headers:{authorization,apikey:env("SUPABASE_ANON_KEY")},signal:AbortSignal.timeout(6000)
    });
    if(!auth.ok)return fail("session",401);
    const user=await auth.json();
    const allowed=env("ETIQUETA_AI_EMAILS").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
    if(!allowed.length||!env("OPENAI_API_KEY"))return fail("setup",503);
    if(!user.id||!user.email_confirmed_at||!allowed.includes(user.email?.toLowerCase()))return fail("access",403);
    if(Number(req.headers.get("content-length"))>20000)return fail("input",400);
    const body=await req.json().catch(()=>null);
    if(typeof body?.pergunta!=="string"||!body.pergunta.trim()||body.pergunta.length>800)return fail("input",400);
    const resumo:Record<string,number>={};
    for(const k of ["registros","pendentes","impressas","pdfPendente","semLocal","unidades"]){
      const n=body.resumo?.[k];
      if(Number.isSafeInteger(n)&&n>=0)resumo[k]=n;
    }
    const historico=Array.isArray(body.historico)?body.historico.slice(-4).map((v:{role:string,text:string})=>({
      role:v?.role==="assistant"?"assistant":"user",content:String(v?.text||"").slice(0,800)
    })):[];
    const response=await fetch("https://api.openai.com/v1/responses",{
      method:"POST",signal:AbortSignal.timeout(30000),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+env("OPENAI_API_KEY")},
      body:JSON.stringify({
        model:"gpt-4.1-mini",store:false,max_output_tokens:550,
        instructions:"Você é Etiqueta AI, assistente do Etiqueta Pro da Prime Truck Center. Responda em português brasileiro em texto simples e curto. Ajude apenas com etiquetas, códigos de barras, estoque, modelos e impressão. Use somente os totais informados. Quantidade é de unidades cadastradas, não saldo real. Não afirme ter acesso a produtos individuais nem ter feito alterações. Para consultar um item, indique a opção Consulta local. Só ofereça rascunho se solicitado para criar etiqueta com nome e código explícitos. Preserve o código como texto e os zeros iniciais. Se não houver fornecedor, use string vazia. Se faltar quantidade, use 1 e avise. Nos demais casos, rascunho deve ser null.",
        input:[...historico,{role:"user",content:JSON.stringify({resumo,pergunta:body.pergunta})}],
        text:{format:{type:"json_schema",name:"etiqueta",strict:true,schema}}
      })
    });
    if(!response.ok)return fail(response.status===429?"quota":"provider",response.status===429?429:502);
    const result=await response.json();
    const message=result.output?.find((o:{type:string})=>o.type==="message");
    const value=JSON.parse(message?.content?.find((o:{type:string})=>o.type==="output_text")?.text);
    if(typeof value?.resposta!=="string")return fail("provider",502);
    return reply(value);
  }catch{return fail("unavailable",503);}
});
