import { forwardRef, memo, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Layer } from './Layers';
import { FriendProfileScreen } from '../screens/FriendProfileScreen';

// Profils d'amis ouverts en calque (18/12/2026, demande de Yllan : « faut que ce soit vraiment rapide »).
//
// Avant, la pile des profils ouverts vivait dans Main : toucher un ami redessinait tout Main (fil, Cercle, profil,
// amis, tous gardés montés) AVANT de commencer le profil. Mesuré au simulateur en mode production : 68 ms de Main
// sur 165 ms avant que le profil s'affiche, soit environ 0,2 s sur un iPhone.
//
// Ici, la pile a son propre état : ouvrir ou fermer un profil ne redessine que ce composant. Main n'apprend qu'après
// coup (onDepth, après l'affichage) qu'un profil est ouvert, pour mettre le fil en pause.

export type ProfileLayersHandle = {
  /** Ouvre le profil par-dessus le reste. Deux appuis rapides sur la même personne ne l'empilent pas deux fois. */
  push: (id: string) => void;
  /** Ferme tous les profils. */
  clear: () => void;
  /** Ferme le profil du dessus. Faux s'il n'y en avait aucun (geste retour Android). */
  pop: () => boolean;
};

type Props = {
  /** Nombre de profils ouverts, prévenu après l'affichage. */
  onDepth: (n: number) => void;
  onOpenProfile: (id: string) => void;
  onDuo: (friendId: string) => void;
  onRelationChanged: () => void;
};

export const ProfileLayers = memo(forwardRef<ProfileLayersHandle, Props>(function ProfileLayers(
  { onDepth, onOpenProfile, onDuo, onRelationChanged }, ref,
) {
  const [stack, setStack] = useState<string[]>([]);
  const stackRef = useRef(stack);
  stackRef.current = stack;

  useImperativeHandle(ref, () => ({
    push: id => setStack(st => (st[st.length - 1] === id ? st : [...st, id])),
    clear: () => setStack(st => (st.length ? [] : st)),
    pop: () => {
      if (!stackRef.current.length) return false;
      setStack(st => st.slice(0, -1));
      return true;
    },
  }), []);

  useEffect(() => { onDepth(stack.length); }, [stack.length, onDepth]);

  // Toute la pile reste montée : en revenant du profil d'un ami d'ami, on retrouve le premier là où on l'avait laissé.
  return (
    <>
      {stack.map((id, i) => (
        <Layer key={`${i}:${id}`} active={i === stack.length - 1}>
          <FriendProfileScreen
            userId={id}
            onClose={() => setStack(st => st.slice(0, i))}
            onOpenProfile={onOpenProfile}
            onDuo={onDuo}
            // Accepter, bloquer, retirer depuis un profil : l'onglet Amis, la pastille des demandes, la carte
            // « veut te rejoindre » et le fil (posts d'une personne bloquée, d'un nouvel ami) se remettent à jour.
            onRelationChanged={onRelationChanged}
          />
        </Layer>
      ))}
    </>
  );
}));
