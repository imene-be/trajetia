import React from 'react'
import { Entete, Interrupteur } from '../composants.jsx'
import { Icone } from '../Icones.jsx'

export default function Profil({ app }) {
  return (
    <div className="ecran">
      <Entete onCloche={() => app.aller('alertes')} />
      <h1 className="titre-page" tabIndex={-1}>Profil</h1>
      <section className="carte-blanche bloc carte-compte">
        <div className="titre-compte">
          <span className="embleme"><Icone nom="user" taille={23} /></span>
          <div><h2>Compte</h2><small>{app.user ? app.user.email : 'Navigation sans compte'}</small></div>
        </div>
        {app.user
          ? <button className="bouton-contour" onClick={app.deconnexion}>Me déconnecter</button>
          : <><p>Connectez-vous pour synchroniser vos favoris et vos alertes.</p>
            <button className="bouton-principal" onClick={app.ouvrirCompte}>Créer un compte ou me connecter</button></>}
      </section>

      <section className="carte-blanche bloc">
        <h2 className="titre-icone"><Icone nom="transfer" taille={19} /> Vos préférences</h2>
        {app.sante?.push && <div className="ligne-reglage">
          <span><b>Notifications sur cet appareil</b><small>Activez également la surveillance du trajet dans Mes favoris.</small></span>
          <Interrupteur actif={app.prefs.notifications} onChange={app.basculerNotifications} label="Notifications" />
        </div>}
        {app.user && app.sante?.push && app.prefs.notifications &&
          <button className="bouton-contour" onClick={app.testerNotification}><Icone nom="bell" taille={16} /> Tester les notifications</button>}
        <label className="ligne-reglage">
          <span><b>Priorité en cas de perturbation</b></span>
          <select value={app.prefs.priorite} onChange={(e) => app.changerPref('priorite', e.target.value)}>
            <option value="arrivee">Arrivée</option><option value="simplicite">Correspondances</option><option value="confort">Marche</option>
          </select>
        </label>
      </section>

      <section className="carte-blanche bloc">
        <h2 className="titre-icone"><Icone nom="shield" taille={19} /> Confidentialité</h2>
        <p>Votre compte contient votre e-mail, vos trajets enregistrés et vos alertes. Les adresses de recherche sont communiquées au service de géocodage de l’IGN. Si vous ouvrez la carte, le fond provient d’OpenStreetMap.</p>
        <div className="ligne-reglage">
          <span><b>Mesure d’audience</b><small>Autorisez un identifiant navigateur pour mesurer les visites du projet. Ce réglage est facultatif.</small></span>
          <Interrupteur actif={app.audience} onChange={app.basculerAudience} label="Mesure d’audience" />
        </div>
        {app.user && <div className="actions-resultat">
          <button className="bouton-contour" onClick={app.exporter}>Télécharger mes données</button>
          <button className="bouton-contour rouge-texte" onClick={app.supprimerCompte}>Supprimer mon compte</button>
        </div>}
      </section>
    </div>
  )
}
