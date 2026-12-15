"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BodySilhouette } from "@/components/silhouettes";
import { BackArrow } from "@/components/BackArrow";
import { ArrowRightIcon } from "@/components/BspIcons";
import { INSTRUMENT_OPTIONS } from "@/lib/site";
import {
  dateBrToIso,
  digitsOnly,
  lookupCep,
  maskCep,
  maskCpf,
  maskDate,
  maskPhone,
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
  const router = useRouter();
  const year = new Date().getFullYear();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [previewId, setPreviewId] = useState("");
  const [d, setD] = useState<Data>({
    email: "", password: "", password2: "", firstName: "", lastName: "", stageName: "", birthDate: "", birthPlace: "",
    cpf: "", rg: "",
    gender: "", silhouette: "m", phone: "", whatsapp: "", address: "", city: "Brasília", state: "DF", zip: "",
    emergencyName: "", emergencyPhone: "", bloodType: "", shirtSize: "", category: "atual", joinYear: String(year),
    leftYear: "", instrument: "", instagram: "", bio: "",
  });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setD((p) => ({ ...p, [k]: e.target.value }));
  const setMasked = (k: string, fn: (v: string) => string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setD((p) => ({ ...p, [k]: fn(e.target.value) }));

  // CEP: ao completar 8 dígitos, busca o endereço e preenche rua, cidade e UF.
  const [cepStatus, setCepStatus] = useState("");
  const lastCep = useRef("");
  useEffect(() => {
    const digits = digitsOnly(d.zip);
    if (digits.length !== 8) {
      lastCep.current = "";
      if (cepStatus) setCepStatus("");
      return;
    }
    if (digits === lastCep.current) return;
    lastCep.current = digits;
    let alive = true;
    setCepStatus("buscando");
    lookupCep(digits)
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
  }, [d.zip]);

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
    const iso = dateBrToIso(d.birthDate);
    if (!iso) return setError("Informe uma data de nascimento válida (DD/MM/AAAA).");
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...d, birthDate: iso }) });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || "Erro ao cadastrar.");
      setLoading(false);
      return;
    }
    router.push("/area-integrante?novo=1");
    router.refresh();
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
            <Field label="Data de nascimento" id="bd"><input id="bd" type="text" inputMode="numeric" className="input" value={d.birthDate} onChange={setMasked("birthDate", maskDate)} placeholder="DD/MM/AAAA" autoComplete="bday" /></Field>
            <Field label="Local de nascimento (cidade/UF)" id="bp"><input id="bp" className="input" value={d.birthPlace} onChange={set("birthPlace")} placeholder="Ex.: Brasília/DF" /></Field>
            <Field label="CPF" id="cpf"><input id="cpf" className="input" value={d.cpf} onChange={setMasked("cpf", maskCpf)} inputMode="numeric" placeholder="000.000.000-00" autoComplete="off" /></Field>
            <Field label="RG" id="rg"><input id="rg" className="input" value={d.rg} onChange={setMasked("rg", maskRg)} placeholder="00.000.000-0" autoComplete="off" /></Field>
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
            <Field label="Telefone" id="ph"><input id="ph" className="input" value={d.phone} onChange={setMasked("phone", maskPhone)} inputMode="tel" autoComplete="tel" placeholder="(61) 99999-9999" /></Field>
            <Field label="WhatsApp (para o perfil público, opcional)" id="wa"><input id="wa" className="input" value={d.whatsapp} onChange={setMasked("whatsapp", maskPhone)} inputMode="tel" placeholder="(61) 99999-9999" /></Field>
            <Field label="Endereço" id="ad" className="sm:col-span-2"><input id="ad" className="input" value={d.address} onChange={set("address")} autoComplete="street-address" placeholder="Rua, número, complemento" /></Field>
            <Field label="Cidade" id="ci"><input id="ci" className="input" value={d.city} onChange={set("city")} /></Field>
            <div className="grid grid-cols-[1fr_1.4fr] gap-4">
              <Field label="UF" id="uf"><select id="uf" className="input" value={d.state} onChange={set("state")}>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Field>
              <Field label="CEP" id="cep">
                <input id="cep" className="input" value={d.zip} onChange={setMasked("zip", maskCep)} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" />
                {cepStatus === "buscando" && <p className="mt-1 text-xs font-semibold text-lago">Buscando endereço…</p>}
                {cepStatus === "ok" && <p className="mt-1 text-xs font-semibold text-lago">Endereço encontrado — confira o número.</p>}
                {cepStatus === "nao-encontrado" && <p className="mt-1 text-xs font-semibold text-sol-700">CEP não encontrado — confira os números.</p>}
              </Field>
            </div>
            <Field label="Contato de emergência (nome)" id="en"><input id="en" className="input" value={d.emergencyName} onChange={set("emergencyName")} /></Field>
            <Field label="Telefone de emergência" id="ep"><input id="ep" className="input" value={d.emergencyPhone} onChange={setMasked("emergencyPhone", maskPhone)} inputMode="tel" placeholder="(61) 99999-9999" /></Field>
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
