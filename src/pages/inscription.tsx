import RegisterForm from '@/components/connexion/RegisterForm';
import SimplePage from '@/components/shared/page/SimplePage';

export default function InscriptionPage() {
  return (
    <SimplePage
      title="Créer votre compte professionnel"
      description="Créez votre compte professionnel France Chaleur Urbaine."
      className="bg-(--background-alt-grey) px-4 py-9 min-h-[75vh]"
    >
      <RegisterForm />
    </SimplePage>
  );
}
