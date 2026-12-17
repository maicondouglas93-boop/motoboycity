import { redirect } from 'next/navigation';

/** A Loja abre no Dashboard, com atalho direto para Produtos quando o cardápio ainda está vazio. */
export default function LojaPage() {
  redirect('/loja/dashboard');
}
