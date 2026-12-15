"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BodySilhouette } from "@/components/silhouettes";
import { BackArrow } from "@/components/BackArrow";
import { ArrowRightIcon } from "@/components/BspIcons";
import { INSTRUMENT_OPTIONS } from "@/lib/site";
import { clearPendingDismissal } from "@/components/PendingDataToast";
import {
  COUNTRIES,
  dateLocalToIso,
  getCountry,
  isValidPostalFor,
  lookupPostal,
  maskDateFor,
  maskDocumentFor,
  maskCpf,
  maskPhoneFor,
  maskPostalFor,
  maskRg,
  validateBlock,
  validateContact,
  validatePersonal,
  type MemberProfileFields,
} from "@/lib/form-masks";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget).entries());
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || "Não foi possível entrar.");
      setLoading(false);
      return;
    }
    clearPendingDismissal();
    router.push("/area-integrante");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <label className="field-label" htmlFor="l-email">E-mail</label>
        <input id="l-email" name="email" type="email" required className="input" autoComplete="email" />
      </div>
      <div>
        <label className="field-label" htmlFor="l-pass">Senha</label>
        <input id="l-pass" name="password" type="password" required className="input" autoComplete="current-password" />
      </div>
      {error && <p className="rounded-2xl bg-sol-100 p-3 text-sm font-semibold text-sol-700" role="alert">{error}</p>}
      <button className="btn btn-sol w-full" disabled={loading}>{loading ? "Entrando…" : "Entrar"}</button>
      <div className="rounded-3xl bg-white p-5 text-center">
        <p className="font-display text-2xl text-lago">Tem tambor? Tem carteirinha.</p>
        <p className="mt-1 text-sm text-tinta">O cadastro é exclusivo para quem já faz parte do bloco.</p>
        <Link href="/cadastro" className="mt-3 inline-flex font-bold text-lago underline underline-offset-4">Quero criar meu acesso de integrante</Link>
      </div>
    </form>
  );
}

type Data = Record<string, string>;
const STEPS = ["Conta", "Você", "Contato", "No bloco"];
const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];

export function RegisterForm() {
  const year = new Date().getFullYear();
  const [sent, setSent] = useState(false);
  const [sentId, setSentId] = useState("");
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [previewId, setPreviewId] = useState("");
  const [d, setD] = useState<Data>({
    email: "", password: "", password2: "", firstName: "", lastName: "", stageName: "", birthDate: "", birthPlace: "",
    country: "BR", cpf: "", rg: "", documentId: "",
    gender: "", silhouette: "m", phone: "", whatsapp: "", address: "", city: "Brasília", state: "DF", zip: "",
    emergencyName: "", emergencyPhone: "", bloodType: "", shirtSize: "", category: "atual", joinYear: String(year),
    leftYear: "", instrument: "", instagram: "", bio: "",
  });
  const cfg = getCountry(d.country);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setD((p) => ({ ...p, [k]: e.target.value }));
  const setMasked = (k: string, fn: (v: string) => string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setD((p) => ({ ...p, [k]: fn(e.target.value) }));

  // Código postal: ao completar um código válido, busca o endereço
  // (ViaCEP no Brasil, Zippopotam.us nos países cobertos) e preenche
  // rua, cidade e estado. Sem cobertura, o endereço é manual.
  const [cepStatus, setCepStatus] = useState("");
  const lastCep = useRef("");
  useEffect(() => {
    const code = d.zip;
    if (!isValidPostalFor(d.country, code)) {
      lastCep.current = "";
      if (cepStatus) setCepStatus("");
      return;
    }
    if (code === lastCep.current) return;
    lastCep.current = code;
    if (getCountry(d.country).postalLookup === null) return;
    let alive = true;
    setCepStatus("buscando");
    lookupPostal(d.country, code)
      .then((addr) => {
        if (!alive) return;
        if (!addr) { setCepStatus("nao-encontrado"); return; }
        setCepStatus("ok");
        setD((prev) => ({
          ...prev,
          address: prev.address.trim() ? prev.address : addr.logradouro,
          city: addr.localidade || prev.city,
          state: addr.uf || prev.state,
        }));
      })
      .catch(() => { if (alive) setCepStatus("nao-encontrado"); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.zip, d.country]);

  // Trocar o país limpa documento, telefone e código postal (cada país
  // tem o seu formato) e ajusta cidade/UF padrão do Brasil.
  const changeCountry = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const country = e.target.value;
    setD((prev) => ({
      ...prev,
      country,
      cpf: "", rg: "", documentId: "", phone: "", whatsapp: "", zip: "",
      emergencyPhone: "",
      city: country === "BR" ? "Brasília" : "",
      state: country === "BR" ? "DF" : "",
    }));
    setCepStatus("");
    lastCep.current = "";
  };

  useEffect(() => {
    let alive = true;
    const y = Number(d.joinYear);
    if (!y) return;
    fetch(`/api/member-id/next?year=${y}`)
      .then((r) => r.json())
      .then((j) => alive && setPreviewId(j.memberId ?? ""))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [d.joinYear]);

  function validate(i: number): string {
    if (i === 0) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return "Informe um e-mail válido.";
      if (d.password.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
      if (d.password !== d.password2) return "As senhas não conferem.";
    }
    if (i === 1) return validatePersonal(d as unknown as MemberProfileFields);
    if (i === 2) return validateContact(d as unknown as MemberProfileFields);
    if (i === 3) {
      const y = Number(d.joinYear);
      if (!y || y < 2013 || y > year) return `O ano de ingresso deve estar entre 2013 e ${year}.`;
      if (d.category === "fundador" && y !== 2013) return "Fundadores ingressaram em 2013.";
      return validateBlock(d as unknown as MemberProfileFields);
    }
    return "";
  }

  function next() {
    const err = validate(step);
    setError(err);
    if (!err) {
      setStep((s) => s + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function submit() {
    for (let i = 0; i <= 3; i++) {
      const err = validate(i);
      if (err) return setError(err);
    }
    const iso = dateLocalToIso(d.country, d.birthDate);
    if (!iso) return setError(`Informe uma data de nascimento válida (${cfg.datePlaceholder}).`);
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...d, birthDate: iso }) });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || "Erro ao cadastrar.");
      setLoading(false);
      return;
    }
    // Sem login automatico: o acesso so e liberado apos a aprovacao do admin.
    setSentId(j.memberId ?? "");
    setSent(true);
    setLoading(false);
  }

  if (sent) {
    return (
      <div className="rounded-[2rem] bg-white p-6 text-center shadow-sm ring-1 ring-tinta/10 sm:p-8">
        <p className="font-display text-3xl text-lago">Cadastro enviado!</p>
        <p className="mt-3 text-sm leading-relaxed text-tinta">
          Seu cadastro foi recebido e está aguardando a aprovação do admin do bloco.
          Assim que for liberado, você entra com seu e-mail e senha.
        </p>
        {sentId && (
          <p className="mt-4 text-sm text-tinta/70">
            Seu ID é <strong className="font-display text-2xl text-lago">{sentId}</strong>
          </p>
        )}
        <Link href="/entrar" className="btn btn-sol mt-6">Ir para o login</Link>
      </div>
    );
  }

  return (
    <div>
      <ol className="mb-8 flex items-center gap-2">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${i <= step ? "bg-sol text-[#0E2E3E]" : "bg-areia text-tinta"}`}>{i + 1}</span>
            <span className="hidden text-sm font-semibold text-tinta sm:block">{s}</span>
            {i < STEPS.length - 1 && <span className={`h-1 flex-1 rounded-full ${i < step ? "bg-sol" : "bg-areia"}`} />}
          </li>
        ))}
      </ol>

      <div className="grid gap-4 sm:grid-cols-2">
        {step === 0 && (
          <>
            <Field className="sm:col-span-2" label="País onde você mora" id="country">
              <select id="country" className="input" value={d.country} onChange={changeCountry}>
                {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            </Field>
            <Field className="sm:col-span-2" label="E-mail" id="email"><input id="email" type="email" className="input" value={d.email} onChange={set("email")} autoComplete="email" /></Field>
            <Field label="Senha (mín. 8 caracteres)" id="pw"><input id="pw" type="password" className="input" value={d.password} onChange={set("password")} autoComplete="new-password" /></Field>
            <Field label="Confirmar senha" id="pw2"><input id="pw2" type="password" className="input" value={d.password2} onChange={set("password2")} autoComplete="new-password" /></Field>
          </>
        )}
        {step === 1 && (
          <>
            <Field label="Nome" id="fn"><input id="fn" className="input" value={d.firstName} onChange={set("firstName")} autoComplete="given-name" /></Field>
            <Field label="Sobrenome" id="ln"><input id="ln" className="input" value={d.lastName} onChange={set("lastName")} autoComplete="family-name" /></Field>
            <Field label="Nome artístico / apelido (opcional)" id="sn" className="sm:col-span-2"><input id="sn" className="input" value={d.stageName} onChange={set("stageName")} placeholder="Como você é conhecido(a) no bloco" /></Field>
            <Field label="Data de nascimento" id="bd"><input id="bd" type="text" inputMode="numeric" className="input" value={d.birthDate} onChange={setMasked("birthDate", (v) => maskDateFor(d.country, v))} placeholder={cfg.datePlaceholder} autoComplete="bday" /></Field>
            <Field label={d.country === "BR" ? "Local de nascimento (cidade/UF)" : `Local de nascimento (cidade/${cfg.stateLabel.toLowerCase()})`} id="bp"><input id="bp" className="input" value={d.birthPlace} onChange={set("birthPlace")} placeholder={d.country === "BR" ? "Ex.: Brasília/DF" : `Cidade, ${cfg.stateLabel.toLowerCase()}`} /></Field>
            {d.country === "BR" ? (
              <>
                <Field label="CPF" id="cpf"><input id="cpf" className="input" value={d.cpf} onChange={setMasked("cpf", maskCpf)} inputMode="numeric" placeholder="000.000.000-00" autoComplete="off" /></Field>
                <Field label="RG" id="rg"><input id="rg" className="input" value={d.rg} onChange={setMasked("rg", maskRg)} placeholder="00.000.000-0" autoComplete="off" /></Field>
              </>
            ) : (
              <Field label={cfg.docLabel} id="doc">
                <input id="doc" className="input" value={d.documentId} onChange={(e) => setD((prev) => ({ ...prev, documentId: maskDocumentFor(prev.country, e.target.value) }))} placeholder={cfg.docPlaceholder} autoComplete="off" />
                {cfg.docHint && <p className="mt-1 text-xs text-tinta/70">{cfg.docHint}</p>}
              </Field>
            )}
            <Field label="Gênero" id="g">
              <select id="g" className="input" value={d.gender} onChange={set("gender")}>
                <option value="">Selecione</option>
                <option>Prefiro não informar</option>
                <option>Feminino</option>
                <option>Masculino</option>
                <option>Não-binário</option>
                <option>Outro</option>
              </select>
            </Field>
            <div>
              <span className="field-label">Silhueta padrão (quando não houver foto)</span>
              <div className="flex gap-3">
                {(["m", "f"] as const).map((v) => (
                  <button type="button" key={v} onClick={() => setD((p) => ({ ...p, silhouette: v }))} aria-pressed={d.silhouette === v}
                    className={`flex flex-1 items-center gap-2 rounded-2xl border-2 p-2 text-sm font-semibold ${d.silhouette === v ? "border-sol bg-sol-100 text-sol-700" : "border-tinta/10 bg-white text-tinta"}`}>
                    <BodySilhouette variant={v} instrument={d.instrument} className="h-14 w-7" /> {v === "m" ? "Masculina" : "Feminina"}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <Field label="Telefone" id="ph"><input id="ph" className="input" value={d.phone} onChange={setMasked("phone", (v) => maskPhoneFor(d.country, v))} inputMode="tel" autoComplete="tel" placeholder={d.country === "BR" ? "(61) 99999-9999" : `+${cfg.ddi}`} /></Field>
            <Field label="WhatsApp (para o perfil público, opcional)" id="wa"><input id="wa" className="input" value={d.whatsapp} onChange={setMasked("whatsapp", (v) => maskPhoneFor(d.country, v))} inputMode="tel" placeholder={d.country === "BR" ? "(61) 99999-9999" : `+${cfg.ddi}`} /></Field>
            <Field label="Endereço" id="ad" className="sm:col-span-2"><input id="ad" className="input" value={d.address} onChange={set("address")} autoComplete="street-address" placeholder="Rua, número, complemento" /></Field>
            <Field label="Cidade" id="ci"><input id="ci" className="input" value={d.city} onChange={set("city")} /></Field>
            <div className="grid grid-cols-[1fr_1.4fr] gap-4">
              {d.country === "BR" ? (
                <Field label="UF" id="uf"><select id="uf" className="input" value={d.state} onChange={set("state")}>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Field>
              ) : (
                <Field label={cfg.stateLabel} id="uf"><input id="uf" className="input" value={d.state} onChange={set("state")} placeholder={cfg.stateLabel} /></Field>
              )}
              <Field label={cfg.postalLabel} id="cep">
                <input id="cep" className="input" value={d.zip} onChange={(e) => setD((prev) => ({ ...prev, zip: maskPostalFor(prev.country, e.target.value) }))} inputMode="text" autoComplete="postal-code" placeholder={cfg.postalPlaceholder} />
                {cepStatus === "buscando" && <p className="mt-1 text-xs font-semibold text-lago">Buscando endereço…</p>}
                {cepStatus === "ok" && <p className="mt-1 text-xs font-semibold text-lago">Endereço encontrado — confira o número.</p>}
                {cepStatus === "nao-encontrado" && <p className="mt-1 text-xs font-semibold text-sol-700">{cfg.postalLabel} não encontrado — confira os números.</p>}
              </Field>
            </div>
            <Field label="Contato de emergência (nome)" id="en"><input id="en" className="input" value={d.emergencyName} onChange={set("emergencyName")} /></Field>
            <Field label="Telefone de emergência" id="ep"><input id="ep" className="input" value={d.emergencyPhone} onChange={setMasked("emergencyPhone", (v) => maskPhoneFor(d.country, v))} inputMode="tel" placeholder={d.country === "BR" ? "(61) 99999-9999" : `+${cfg.ddi}`} /></Field>
            <Field label="Tipo sanguíneo" id="bt">
              <select id="bt" className="input" value={d.bloodType} onChange={set("bloodType")}>
                <option value="">Selecione</option>
                <option value="Não sei">Não sei</option>
                {["A+","A-","B+","B-","AB+","AB-","O+","O-"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Tamanho da camiseta" id="sh">
              <select id="sh" className="input" value={d.shirtSize} onChange={set("shirtSize")}>
                <option value="">Selecione</option>
                {["PP","P","M","G","GG","XG"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          </>
        )}
        {step === 3 && (
          <>
            <div className="sm:col-span-2">
              <span className="field-label">Qual é a sua relação com o bloco?</span>
              <div className="grid gap-3 sm:grid-cols-3">
                {[["fundador", "Fundador(a)", "Estava no começo, em 2013"], ["atual", "Formação atual", "Toco hoje no bloco"], ["ex", "Já passei pelo bloco", "Toquei e segui outro caminho"]].map(([v, t, s]) => (
                  <button type="button" key={v} aria-pressed={d.category === v}
                    onClick={() => setD((p) => ({ ...p, category: v, joinYear: v === "fundador" ? "2013" : p.joinYear }))}
                    className={`rounded-2xl border-2 p-4 text-left ${d.category === v ? "border-sol bg-sol-100" : "border-tinta/10 bg-white"}`}>
                    <strong className="block">{t}</strong><span className="text-sm text-tinta">{s}</span>
                  </button>
                ))}
              </div>
            </div>
            <Field label="Ano em que entrou no bloco" id="jy">
              <select id="jy" className="input" value={d.joinYear} onChange={set("joinYear")}>
                {Array.from({ length: year - 2012 }, (_, i) => year - i).map((y) => <option key={y}>{y}</option>)}
              </select>
            </Field>
            {d.category === "ex" ? (
              <Field label="Até que ano ficou?" id="ly"><input id="ly" type="number" min={Number(d.joinYear)} max={year} className="input" value={d.leftYear} onChange={set("leftYear")} /></Field>
            ) : (
              <div className="rounded-2xl bg-lago p-4 text-creme">
                <p className="text-xs font-bold uppercase tracking-widest">Seu ID será</p>
                <p className="font-display text-4xl">{previewId || `${d.joinYear}-…`}</p>
              </div>
            )}
            <Field label="Instrumento" id="in">
              <select id="in" className="input" value={d.instrument} onChange={set("instrument")}>
                <option value="">Selecione</option>
                {INSTRUMENT_OPTIONS.map((i) => <option key={i}>{i}</option>)}
              </select>
            </Field>
            <Field label="Instagram (opcional)" id="ig"><input id="ig" className="input" value={d.instagram} onChange={set("instagram")} placeholder="@seuinsta" /></Field>
            <Field label="Sua história no bloco (aparece no seu destaque)" id="bio" className="sm:col-span-2">
              <textarea id="bio" className="input" value={d.bio} onChange={set("bio")} placeholder="Como você chegou, o que o instrumento significa para você, memórias do bloco…" />
            </Field>
          </>
        )}
      </div>

      {error && <p className="mt-5 rounded-2xl bg-sol-100 p-3 text-sm font-semibold text-sol-700" role="alert">{error}</p>}

      <div className="mt-8 flex items-center justify-between gap-3">
        {step > 0 ? <button type="button" className="btn btn-ghost min-h-11 !text-tinta" onClick={() => { setError(""); setStep(step - 1); }}><BackArrow className="h-4 w-auto" /> Voltar</button> : <span />}
        {step < 3 ? (
          <button type="button" className="btn btn-sol" onClick={next}>Continuar <ArrowRightIcon className="ml-1 inline h-4 w-4 align-[-2px]" /></button>
        ) : (
          <button type="button" className="btn btn-sol" onClick={submit} disabled={loading}>{loading ? "Criando…" : "Criar meu cadastro"}</button>
        )}
      </div>
      <p className="mt-6 text-center text-sm text-tinta">Já tem conta? <Link href="/entrar" className="font-bold text-lago underline">Entrar</Link></p>
    </div>
  );
}

function Field({ label, id, children, className = "" }: { label: string; id: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="field-label" htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}
