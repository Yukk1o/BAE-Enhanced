    pub(super) fn cancel_pending(&mut self) {
        if let Some(job) = &mut self.job {
            job.obsolete = true;
        }
    }

    pub(super) fn retire(&mut self) {
        // The shell can still hold the old display handle until its next
        // sync. Never publish a different port into that same slot.
        self.cancel_pending();
        if self.view.take().is_some() {
            self.registry.remove(self.slot);
            self.slot = self.registry.create(NAME);
        }
        self.group = None;
        self.last = None;
        // A finished pipeline is code, not pixels. The exact shader and
        // layout checks still apply. The next draw rewrites all constants.
    }

