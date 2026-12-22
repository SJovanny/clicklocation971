-- Photo détourée de la défonceuse ; une photo déjà déposée par l'administrateur est gardée.
update public.machines set image = '/machines/defonceuse.webp' where id = 'defonceuse' and image is null;
